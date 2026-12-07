import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  connectSocket,
  cookieHeader,
  createUser,
  freshIp,
  http,
  resetState,
  startTestServer,
  type TestContext,
  waitForDisconnect,
  waitForEvent,
} from "./helpers/server.ts";

type ErrorBody = { error: { code: string; message: string } };
type UserBody = { user: { id: string; username: string; displayName: string } };

let ctx: TestContext;

beforeAll(async () => {
  ctx = await startTestServer({}, { sessionRevalidateMs: 150 });
});
afterAll(async () => {
  await ctx.stop();
});
beforeEach(async () => {
  await resetState(ctx);
});

const PASSWORD = "correct-horse-battery";

describe("registration", () => {
  test("creates the user, sets a hardened session cookie and never leaks email or token", async () => {
    const res = await http<UserBody>(ctx, "POST", "/api/register", {
      body: { username: "Cagri_1", displayName: "  Çağrı  Öğüt ", password: PASSWORD },
    });
    expect(res.status).toBe(201);
    expect(res.body.user.username).toBe("cagri_1");
    expect(res.body.user.displayName).toBe("Çağrı Öğüt");
    expect(JSON.stringify(res.body)).not.toMatch(/email|token|users\.invalid/i);
    const cookie = res.cookies.find((c) => c.startsWith("magdurlar.session_token="));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const me = await http<UserBody>(ctx, "GET", "/api/me", { cookie: cookieHeader(res.cookies) });
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(res.body.user.id);
  });

  test("rejects duplicate usernames case-insensitively", async () => {
    const existing = await createUser(ctx, "dup");
    const again = await http<ErrorBody>(ctx, "POST", "/api/register", {
      body: { username: existing.username.toUpperCase(), displayName: "X", password: PASSWORD },
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("USERNAME_TAKEN");
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  test.each([
    [{ username: "ab", displayName: "A", password: PASSWORD }],
    [{ username: "İsmail", displayName: "A", password: PASSWORD }],
    [{ username: "valid_name", displayName: "A", password: "short" }],
    [{ username: "valid_name", displayName: "\u{202E}evil", password: PASSWORD }],
    [{ username: "valid_name", displayName: "A", password: PASSWORD, email: "a@b.c" }],
    [{ username: "valid_name", displayName: "A", password: PASSWORD, id: "forced-id" }],
    ["not-an-object"],
  ])("rejects invalid payload %#", async (body) => {
    const res = await http<ErrorBody>(ctx, "POST", "/api/register", { body });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  test.each([null, "https://evil.example"])("rejects origin %p", async (origin) => {
    const res = await http<ErrorBody>(ctx, "POST", "/api/register", {
      origin,
      body: { username: "valid_name", displayName: "A", password: PASSWORD },
    });
    expect(res.status).toBe(403);
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  test("is rate limited per client IP", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await http(ctx, "POST", "/api/register", {
        ip,
        body: { username: `burst${i}`, displayName: "B", password: PASSWORD },
      });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 201)).toBe(true);
    expect(statuses[5]).toBe(429);
  });
});

describe("login and logout", () => {
  test("logs in with any username casing and rejects bad credentials uniformly", async () => {
    const user = await createUser(ctx, "login");
    const ok = await http<UserBody>(ctx, "POST", "/api/login", {
      body: { username: user.username.toUpperCase(), password: PASSWORD },
    });
    expect(ok.status).toBe(200);
    expect(cookieHeader(ok.cookies)).toContain("magdurlar.session_token=");

    const wrong = await http<ErrorBody>(ctx, "POST", "/api/login", {
      body: { username: user.username, password: "nope-nope-nope" },
    });
    const missing = await http<ErrorBody>(ctx, "POST", "/api/login", {
      body: { username: "ghost_user", password: PASSWORD },
    });
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.body.error).toEqual(missing.body.error);
  });

  test("locks a username after repeated failures, across IPs", async () => {
    const user = await createUser(ctx, "lock");
    for (let i = 0; i < 10; i++) {
      await http(ctx, "POST", "/api/login", { body: { username: user.username, password: "wrong-password-x" } });
    }
    const res = await http<ErrorBody>(ctx, "POST", "/api/login", {
      body: { username: user.username, password: PASSWORD },
    });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
  });

  test("logout invalidates the session", async () => {
    const user = await createUser(ctx, "out");
    const out = await http(ctx, "POST", "/api/logout", { cookie: user.cookie });
    expect(out.status).toBe(204);
    expect(out.cookies.join(";")).toMatch(/magdurlar\.session_token=;/);
    const me = await http<ErrorBody>(ctx, "GET", "/api/me", { cookie: user.cookie });
    expect(me.status).toBe(401);
  });
});

describe("protected endpoints", () => {
  test.each([
    ["no cookie", undefined],
    ["garbage cookie", "magdurlar.session_token=garbage"],
  ])("rejects %s", async (_label, cookie) => {
    const res = await http<ErrorBody>(ctx, "GET", "/api/me", cookie ? { cookie } : {});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  test("rejects a cookie with a tampered signature", async () => {
    const user = await createUser(ctx, "tamper");
    const tampered = user.cookie.replace(/\.([^.;]+)$/, ".AAAA$1").replace(/(=[^.]+)\./, "$1x.");
    const res = await http(ctx, "GET", "/api/me", { cookie: tampered });
    expect(res.status).toBe(401);
  });

  test("profile updates are origin-checked, validated and identity is server-derived", async () => {
    const user = await createUser(ctx, "prof");
    const other = await createUser(ctx, "other");
    const foreign = await http(ctx, "PATCH", "/api/me", {
      cookie: user.cookie,
      origin: "https://evil.example",
      body: { displayName: "Hacked" },
    });
    expect(foreign.status).toBe(403);
    const smuggled = await http(ctx, "PATCH", "/api/me", {
      cookie: user.cookie,
      body: { displayName: "Hacked", userId: other.id },
    });
    expect(smuggled.status).toBe(400);
    const ok = await http<UserBody>(ctx, "PATCH", "/api/me", { cookie: user.cookie, body: { displayName: "Yeni Ad" } });
    expect(ok.status).toBe(200);
    const me = await http<UserBody>(ctx, "GET", "/api/me", { cookie: user.cookie });
    expect(me.body.user.displayName).toBe("Yeni Ad");
    const otherMe = await http<UserBody>(ctx, "GET", "/api/me", { cookie: other.cookie });
    expect(otherMe.body.user.displayName).toBe(other.displayName);
  });

  test("password change revokes other sessions", async () => {
    const user = await createUser(ctx, "pw");
    const second = await http(ctx, "POST", "/api/login", { body: { username: user.username, password: PASSWORD } });
    const secondCookie = cookieHeader(second.cookies);
    const bad = await http(ctx, "POST", "/api/me/password", {
      cookie: user.cookie,
      body: { currentPassword: "wrong-password-x", newPassword: "another-long-password" },
    });
    expect(bad.status).toBe(401);
    const ok = await http(ctx, "POST", "/api/me/password", {
      cookie: user.cookie,
      body: { currentPassword: PASSWORD, newPassword: "another-long-password" },
    });
    expect(ok.status).toBe(204);
    expect((await http(ctx, "GET", "/api/me", { cookie: secondCookie })).status).toBe(401);
    expect((await http(ctx, "GET", "/api/me", { cookie: cookieHeader(ok.cookies) })).status).toBe(200);
  });
});

describe("session revocation and refresh (review checkpoint 2)", () => {
  test("a session deleted in Postgres is rejected immediately over HTTP and sockets", async () => {
    const user = await createUser(ctx, "revoke");
    const socket = await connectSocket(ctx, user.cookie);
    await ctx.prisma.session.deleteMany({ where: { userId: user.id } });
    expect((await http(ctx, "GET", "/api/me", { cookie: user.cookie })).status).toBe(401);
    const disconnected = waitForDisconnect(socket);
    const res = await new Promise<{ ok: boolean; error?: { code: string } }>((resolve) =>
      (socket as unknown as { emit(e: string, p: unknown, cb: (r: never) => void): void }).emit(
        "room:sync",
        {},
        resolve,
      ),
    );
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("UNAUTHENTICATED");
    await disconnected;
  });

  test("concurrent login attempts cannot exceed the per-username limit", async () => {
    const user = await createUser(ctx, "burst");
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        http<ErrorBody>(ctx, "POST", "/api/login", { body: { username: user.username, password: "wrong-password-x" } }),
      ),
    );
    expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(10);
    expect(results.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(10);
  });

  test("an aging session is extended and the refreshed cookie is forwarded", async () => {
    const user = await createUser(ctx, "refresh");
    const day = 24 * 60 * 60 * 1000;
    await ctx.prisma.session.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() + 28 * day) },
    });
    const res = await http(ctx, "GET", "/api/me", { cookie: user.cookie });
    expect(res.status).toBe(200);
    expect(res.cookies.some((c) => c.startsWith("magdurlar.session_token="))).toBe(true);
    const session = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * day);
  });
});

describe("registration policy", () => {
  test("closed mode rejects sign-ups", async () => {
    const closed = await startTestServer({ REGISTRATION_MODE: "closed" });
    try {
      const res = await http<ErrorBody>(closed, "POST", "/api/register", {
        body: { username: "closed_user", displayName: "C", password: PASSWORD },
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("REGISTRATION_CLOSED");
      expect((await http<{ registrationMode: string }>(closed, "GET", "/api/config")).body.registrationMode).toBe(
        "closed",
      );
    } finally {
      await closed.stop();
    }
  });

  test("registration needs no invitation code, even with leftover invite settings", async () => {
    const leftover = await startTestServer({ REGISTRATION_MODE: "invite", REGISTRATION_INVITE_CODE: "dostlar-2026" });
    try {
      const body = { username: "open_user", displayName: "O", password: PASSWORD };
      expect((await http(leftover, "POST", "/api/register", { body })).status).toBe(201);
      expect((await http<{ registrationMode: string }>(leftover, "GET", "/api/config")).body.registrationMode).toBe(
        "open",
      );
      // The field no longer exists in the contract.
      const stale = await http<ErrorBody>(leftover, "POST", "/api/register", {
        body: { ...body, username: "stale_tab", inviteCode: "dostlar-2026" },
      });
      expect(stale.status).toBe(400);
      expect(stale.body.error.code).toBe("VALIDATION_ERROR");
      const login = await http(leftover, "POST", "/api/login", {
        body: { username: "open_user", password: PASSWORD },
      });
      expect(login.status).toBe(200);
    } finally {
      await leftover.stop();
    }
  });

  test("production cookies are Secure", async () => {
    const prod = await startTestServer({ NODE_ENV: "production", ENABLE_TEST_GAMES: "false" });
    try {
      const res = await http(prod, "POST", "/api/register", {
        body: { username: "prod_user", displayName: "P", password: PASSWORD },
      });
      expect(res.status).toBe(201);
      const cookie = res.cookies.find((c) => c.includes("session_token="));
      expect(cookie).toMatch(/^__Secure-/);
      expect(cookie).toMatch(/;\s*Secure/i);
    } finally {
      await prod.stop();
    }
  });
});

describe("socket authentication", () => {
  test("rejects handshakes without a valid session", async () => {
    await expect(connectSocket(ctx, undefined)).rejects.toThrow(/UNAUTHENTICATED/);
    await expect(connectSocket(ctx, "magdurlar.session_token=forged.sig")).rejects.toThrow(/UNAUTHENTICATED/);
  });

  test("rejects foreign origins even with a valid session", async () => {
    const user = await createUser(ctx, "sockorigin");
    await expect(connectSocket(ctx, user.cookie, { origin: "https://evil.example" })).rejects.toThrow();
  });

  test("logout ends the session's sockets", async () => {
    const user = await createUser(ctx, "sockout");
    const socket = await connectSocket(ctx, user.cookie);
    const ended = waitForEvent(socket, "session:ended");
    const disconnected = waitForDisconnect(socket);
    await http(ctx, "POST", "/api/logout", { cookie: user.cookie });
    expect((await ended).reason).toBe("signed_out");
    expect(await disconnected).toBe("io server disconnect");
  });

  test("revoked or expired sessions are swept", async () => {
    const user = await createUser(ctx, "sweep");
    const keep = await createUser(ctx, "keep");
    const socket = await connectSocket(ctx, user.cookie);
    const keepSocket = await connectSocket(ctx, keep.cookie);
    const disconnected = waitForDisconnect(socket);
    await ctx.prisma.session.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await disconnected).toBe("io server disconnect");
    expect(keepSocket.connected).toBe(true);
    keepSocket.close();
  });
});
