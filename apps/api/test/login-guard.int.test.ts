import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { LOGIN_LIMITS, LoginGuard } from "../src/auth/login-guard.ts";
import { ipScope } from "../src/infra/ip-scope.ts";
import {
  cookieHeader,
  createUser,
  freshIp,
  http,
  resetState,
  startTestServer,
  TEST_ORIGIN,
  type TestContext,
} from "./helpers/server.ts";

const PASSWORD = "correct-horse-battery";
const WRONG = "definitely-wrong-password-9";
let ctx: TestContext;

beforeAll(async () => {
  ctx = await startTestServer();
});
afterAll(async () => {
  await ctx.stop();
});
beforeEach(async () => {
  await resetState(ctx);
});

interface ErrorBody {
  error: { code: string };
}
const login = (username: string, password: string, ip: string) =>
  http<ErrorBody>(ctx, "POST", "/api/login", { ip, body: { username, password } });
const code = (res: { body: ErrorBody | null }) => res.body?.error?.code;

describe("ipScope", () => {
  test("IPv4 stays as is, IPv6 collapses to its /64, mapped IPv4 counts as IPv4", () => {
    expect(ipScope("203.0.113.7")).toBe("203.0.113.7");
    expect(ipScope("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(ipScope("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("2001:0db8:0001:0002::/64");
    expect(ipScope("2001:db8:1:2::1")).toBe("2001:0db8:0001:0002::/64");
    expect(ipScope("2001:DB8:1:2:ffff::")).toBe("2001:0db8:0001:0002::/64");
    expect(ipScope("2001:db8::1")).toBe("2001:0db8:0000:0000::/64");
  });
  test("missing or malformed addresses share one bucket instead of escaping the limit", () => {
    expect(ipScope(undefined)).toBe("unknown");
    expect(ipScope("not-an-ip")).toBe("unknown");
    expect(ipScope("")).toBe("unknown");
  });
});

describe("targeted lock-out", () => {
  test("a stranger can use up only their own address's budget; the owner signs in from elsewhere", async () => {
    const owner = await createUser(ctx, "victim");
    const attacker = freshIp();
    for (let i = 0; i < LOGIN_LIMITS.pair.max; i++)
      expect(code(await login(owner.username, WRONG, attacker))).toBe("INVALID_CREDENTIALS");
    expect(code(await login(owner.username, WRONG, attacker))).toBe("RATE_LIMITED");
    // The attacker's address is now blocked even with the right password: that is the brute-force protection.
    expect((await login(owner.username, PASSWORD, attacker)).status).toBe(429);
    // The owner, from another address, is not affected.
    const ok = await login(owner.username, PASSWORD, freshIp());
    expect(ok.status).toBe(200);
  });

  test("the same applies to an IPv6 /64: rotating the host part does not help", async () => {
    const owner = await createUser(ctx, "v6victim");
    for (let i = 0; i < LOGIN_LIMITS.pair.max; i++) {
      await login(owner.username, WRONG, `2001:db8:aa:bb:${i + 1}::${i + 7}`);
    }
    expect((await login(owner.username, WRONG, "2001:db8:aa:bb:ffff::1")).status).toBe(429);
    expect((await login(owner.username, PASSWORD, "2001:db8:aa:cc::1")).status).toBe(200);
  });

  test("a correct password clears the pair counter of that address", async () => {
    const owner = await createUser(ctx, "clearpair");
    const ip = freshIp();
    for (let i = 0; i < 3; i++) await login(owner.username, WRONG, ip);
    expect((await login(owner.username, PASSWORD, ip)).status).toBe(200);
    for (let i = 0; i < LOGIN_LIMITS.pair.max; i++) expect((await login(owner.username, WRONG, ip)).status).toBe(401);
  });
});

describe("distributed attempts", () => {
  test("many addresses push the account over its ceiling: unknown addresses are refused, known ones are not", async () => {
    const owner = await createUser(ctx, "distributed");
    const homeIp = freshIp();
    expect((await login(owner.username, PASSWORD, homeIp)).status).toBe(200);
    for (let i = 0; i < LOGIN_LIMITS.account.max; i++) {
      expect(code(await login(owner.username, WRONG, freshIp()))).toBe("INVALID_CREDENTIALS");
    }
    // A stranger with the right password is turned away while the distributed guessing lasts (bounded, see TTL).
    expect((await login(owner.username, PASSWORD, freshIp())).status).toBe(429);
    // The owner's usual address still works, and signing in clears the account counter.
    expect((await login(owner.username, PASSWORD, homeIp)).status).toBe(200);
    expect((await login(owner.username, PASSWORD, freshIp())).status).toBe(200);
  });

  test("one address trying many accounts is stopped by the source limit", async () => {
    const guard = new LoginGuard(ctx.redis, "unit-test-secret-unit-test-secret-1234");
    const ip = "198.51.100.9";
    const verdicts: string[] = [];
    for (let i = 0; i < LOGIN_LIMITS.source.max + 1; i++) verdicts.push(await guard.admit(`name${i}`, ip));
    expect(verdicts.slice(0, LOGIN_LIMITS.source.max).every((v) => v === "allowed")).toBe(true);
    expect(verdicts.at(-1)).toBe("source");
    // Another address is unaffected, and a correct password does not refund the source budget.
    expect(await guard.admit("name0", "198.51.100.10")).toBe("allowed");
    await guard.succeeded("name1", ip);
    expect(await guard.admit("name2", ip)).toBe("source");
  });
});

describe("enumeration resistance", () => {
  test("an unknown name and a real name behave identically under the limits", async () => {
    const real = await createUser(ctx, "realname");
    const ghost = "ghost_unreg";
    const ipA = freshIp();
    const ipB = freshIp();
    const realSeq: (string | undefined)[] = [];
    const ghostSeq: (string | undefined)[] = [];
    for (let i = 0; i < LOGIN_LIMITS.pair.max + 2; i++) {
      realSeq.push(code(await login(real.username, WRONG, ipA)));
      ghostSeq.push(code(await login(ghost, WRONG, ipB)));
    }
    expect(realSeq).toEqual(ghostSeq);
    expect(realSeq.at(-1)).toBe("RATE_LIMITED");
  });

  test("the account ceiling hits unknown names too", async () => {
    const ghost = "ghost_distributed";
    for (let i = 0; i < LOGIN_LIMITS.account.max; i++) await login(ghost, WRONG, freshIp());
    expect(code(await login(ghost, WRONG, freshIp()))).toBe("RATE_LIMITED");
  });
});

describe("storage", () => {
  test("every key is bounded, and none holds a raw name, address or password", async () => {
    const owner = await createUser(ctx, "keysuser");
    const ip = "203.0.113.77";
    await login(owner.username, WRONG, ip);
    await login(owner.username, PASSWORD, ip);
    await login("ghost_keys", WRONG, ip);
    const keys = await ctx.redis.keys("rl:login-*");
    expect(keys.length).toBeGreaterThanOrEqual(4);
    for (const key of keys) {
      expect(key).toMatch(/^rl:login-(src|pair|acct|known):[0-9a-f]{32}$/);
      expect(key).not.toContain(owner.username);
      expect(key).not.toContain(ip);
      const ttl = await ctx.redis.ttl(key);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(LOGIN_LIMITS.known.ttlSec);
    }
    // Members of the remembered-address set are hashes as well.
    const known = keys.find((k) => k.startsWith("rl:login-known:")) as string;
    for (const member of await ctx.redis.zrange(known, 0, -1)) expect(member).toMatch(/^[0-9a-f]{32}$/);
    // Windowed counters end within their window; nothing is a permanent lock.
    for (const key of keys.filter((k) => !k.startsWith("rl:login-known:"))) {
      expect(await ctx.redis.ttl(key)).toBeLessThanOrEqual(
        Math.max(LOGIN_LIMITS.account.windowSec, LOGIN_LIMITS.source.windowSec),
      );
    }
  });

  test("refused requests from one address do not count against the account", async () => {
    const guard = new LoginGuard(ctx.redis, "unit-test-secret-unit-test-secret-1234");
    const attacker = "198.51.100.77";
    const verdicts: string[] = [];
    for (let i = 0; i < 40; i++) verdicts.push(await guard.admit("victim", attacker));
    expect(verdicts.filter((v) => v === "allowed")).toHaveLength(LOGIN_LIMITS.pair.max);
    const [key] = await ctx.redis.keys("rl:login-acct:*");
    expect(Number(await ctx.redis.get(key as string))).toBe(LOGIN_LIMITS.pair.max);
    // The owner from an address nobody has seen is still let through.
    expect(await guard.admit("victim", "203.0.113.9")).toBe("allowed");
  });

  test("the remembered addresses are capped", async () => {
    const guard = new LoginGuard(ctx.redis, "unit-test-secret-unit-test-secret-1234");
    for (let i = 0; i < LOGIN_LIMITS.known.max + 15; i++) await guard.succeeded("capped", `192.0.2.${i}`);
    const [known] = await ctx.redis.keys("rl:login-known:*");
    expect(await ctx.redis.zcard(known as string)).toBe(LOGIN_LIMITS.known.max);
  });

  test("deleting an account removes its account counter and remembered addresses", async () => {
    const owner = await createUser(ctx, "forgotten");
    const ip = freshIp();
    expect((await login(owner.username, PASSWORD, ip)).status).toBe(200);
    await login(owner.username, WRONG, ip);
    expect(
      (await ctx.redis.keys("rl:login-acct:*")).length + (await ctx.redis.keys("rl:login-known:*")).length,
    ).toBeGreaterThan(0);
    const del = await http(ctx, "POST", "/api/me/delete", {
      cookie: owner.cookie,
      body: { password: PASSWORD, confirmation: owner.username },
    });
    expect(del.status).toBe(200);
    expect(await ctx.redis.keys("rl:login-acct:*")).toEqual([]);
    expect(await ctx.redis.keys("rl:login-known:*")).toEqual([]);
  });

  test("Redis failure fails closed", async () => {
    const guard = new LoginGuard(
      {
        multi: () => ({
          incr() {
            return this;
          },
          expire() {
            return this;
          },
          zscore() {
            return this;
          },
          exec: async () => null,
        }),
      } as never,
      "unit-test-secret-unit-test-secret-1234",
    );
    await expect(guard.admit("x", "1.2.3.4")).rejects.toThrow("login limiter unavailable");
  });
});

describe("trusted proxy handling", () => {
  test("the address comes from the proxy header only when the proxy is trusted", async () => {
    const owner = await createUser(ctx, "proxytrust");
    const fixed = freshIp();
    // Same forwarded address: one counter. A different forwarded address starts another.
    for (let i = 0; i < LOGIN_LIMITS.pair.max; i++) await login(owner.username, WRONG, fixed);
    expect((await login(owner.username, WRONG, fixed)).status).toBe(429);
    expect((await login(owner.username, WRONG, freshIp())).status).toBe(401);

    const untrusted = await startTestServer({ TRUST_PROXY: "false" });
    try {
      const other = await createUser(untrusted, "proxynone");
      // Without trust, a forged header is ignored: every request counts against the socket address.
      const results: number[] = [];
      for (let i = 0; i < LOGIN_LIMITS.pair.max + 2; i++) {
        const res = await fetch(`${untrusted.baseUrl}/api/login`, {
          method: "POST",
          headers: { origin: TEST_ORIGIN, "content-type": "application/json", "x-forwarded-for": freshIp() },
          body: JSON.stringify({ username: other.username, password: WRONG }),
        });
        results.push(res.status);
      }
      expect(results.slice(-2)).toEqual([429, 429]);
    } finally {
      await untrusted.stop();
    }
  });
});

describe("cross-session reauthentication limits", () => {
  const attempt = (userCookie: string, username: string, password: string) =>
    http<ErrorBody>(ctx, "POST", "/api/me/delete", { cookie: userCookie, body: { password, confirmation: username } });
  const signIn = async (username: string) => {
    const res = await login(username, PASSWORD, freshIp());
    return cookieHeader(res.cookies);
  };

  test("one session cannot use up more than 8 of the account's 20 attempts in an hour", async () => {
    const owner = await createUser(ctx, "stolen");
    const sessionId = (await ctx.prisma.session.findFirstOrThrow({ where: { userId: owner.id } })).id;
    const outcomes: (string | undefined)[] = [];
    for (let i = 0; i < 10; i++) {
      // Skip the 15-minute window so the hour limit is what decides.
      await ctx.redis.del(`rl:reauth:${sessionId}`);
      outcomes.push(code(await attempt(owner.cookie, owner.username, WRONG)));
    }
    expect(outcomes.slice(0, 8).every((c) => c === "INVALID_CREDENTIALS")).toBe(true);
    expect(outcomes.slice(8)).toEqual(["RATE_LIMITED", "RATE_LIMITED"]);
    // The account counter holds 8 (a refused attempt does not reach it), so the owner's other session still works.
    expect(Number(await ctx.redis.get(`rl:reauth-acct:${owner.id}`))).toBe(8);
    const other = await signIn(owner.username);
    const ok = await http(ctx, "POST", "/api/me/export", { cookie: other, body: { password: PASSWORD } });
    expect(ok.status).toBe(200);
  });

  test("an attempt that arrives after the account is gone leaves no counter behind", async () => {
    const owner = await createUser(ctx, "racegone");
    const second = await signIn(owner.username);
    const gone = await http(ctx, "POST", "/api/me/delete", {
      cookie: owner.cookie,
      body: { password: PASSWORD, confirmation: owner.username },
    });
    expect(gone.status).toBe(200);
    for (const route of ["/api/me/export", "/api/me/username"]) {
      const res = await http<ErrorBody>(ctx, "POST", route, {
        cookie: second,
        body: { password: WRONG, username: "another_name" },
      });
      expect(res.status).toBe(401);
    }
    expect(await ctx.redis.keys("rl:reauth*")).toEqual([]);
    expect(await ctx.redis.keys("rl:export:*")).toEqual([]);
    expect(await ctx.redis.keys("rl:username:*")).toEqual([]);
  });
});

describe("closure review: bounded keys and username reuse", () => {
  test("requests refused for their address create no per-username keys", async () => {
    const guard = new LoginGuard(ctx.redis, "closure-secret");
    const ip = freshIp();
    const total = LOGIN_LIMITS.source.max + 60;
    for (let i = 0; i < total; i++) await guard.admit(`rotating-${i}`, ip);
    const pairKeys = await ctx.redis.keys("rl:login-pair:*");
    expect(pairKeys.length).toBeLessThanOrEqual(LOGIN_LIMITS.source.max);
    expect(await guard.admit("one-more", ip)).toBe("source");
  });

  test("renaming an account drops the remembered addresses of the old name", async () => {
    const user = await createUser(ctx, "oldname");
    const ip = freshIp();
    expect((await login(user.username, PASSWORD, ip)).status).toBe(200);
    expect((await ctx.redis.keys("rl:login-known:*")).length).toBe(1);
    const res = await http(ctx, "POST", "/api/me/username", {
      cookie: user.cookie,
      body: { username: "brand_new_name", password: PASSWORD },
    });
    expect(res.status).toBe(200);
    expect((await ctx.redis.keys("rl:login-known:*")).length).toBe(0);
  });
});
