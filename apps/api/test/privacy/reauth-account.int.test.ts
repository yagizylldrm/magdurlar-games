import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  cookieHeader,
  createUser,
  freshIp,
  http,
  resetState,
  startTestServer,
  TEST_ORIGIN,
  type TestContext,
  type TestUser,
} from "../helpers/server.ts";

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

async function login(user: TestUser): Promise<string> {
  const res = await fetch(`${ctx.baseUrl}/api/login`, {
    method: "POST",
    headers: { origin: TEST_ORIGIN, "content-type": "application/json", "x-forwarded-for": freshIp() },
    body: JSON.stringify({ username: user.username, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return cookieHeader(res.headers.getSetCookie());
}

/** A sensitive action that fails at the password check without changing anything. */
const attempt = (user: TestUser, cookie: string, password: string) =>
  http<{ error: { code: string } }>(ctx, "POST", "/api/me/delete", {
    cookie,
    body: { password, confirmation: user.username },
  });
const code = (res: { body: { error?: { code: string } } | null }) => res.body?.error?.code;

describe("account-wide reauthentication limit", () => {
  test("guesses spread over many sessions still add up, with no way around the ceiling", async () => {
    const user = await createUser(ctx, "multi");
    const cookies = [user.cookie];
    for (let i = 0; i < 5; i++) cookies.push(await login(user));
    // Four wrong guesses per session: each session stays under its own limit of five.
    const outcomes: (string | undefined)[] = [];
    for (let round = 0; round < 4; round++) {
      for (const cookie of cookies) outcomes.push(code(await attempt(user, cookie, WRONG)));
    }
    expect(outcomes.slice(0, 20).every((c) => c === "INVALID_CREDENTIALS")).toBe(true);
    expect(outcomes.slice(20)).toEqual(["RATE_LIMITED", "RATE_LIMITED", "RATE_LIMITED", "RATE_LIMITED"]);
    // Even the right password waits: otherwise the ceiling would not stop guessing.
    const blocked = await attempt(user, cookies[0] as string, PASSWORD);
    expect(blocked.status).toBe(429);
    expect(await ctx.prisma.user.count({ where: { id: user.id } })).toBe(1);
  });

  test("a new session made by signing in with the password clears the account counter", async () => {
    const user = await createUser(ctx, "recover");
    const cookies = [user.cookie];
    for (let i = 0; i < 3; i++) cookies.push(await login(user));
    for (let round = 0; round < 5; round++) for (const cookie of cookies) await attempt(user, cookie, WRONG);
    expect(code(await attempt(user, cookies[0] as string, WRONG))).toBe("RATE_LIMITED");
    // The owner knows the password, so signing in works and starts the count again.
    const fresh = await login(user);
    const res = await http(ctx, "POST", "/api/me/export", { cookie: fresh, body: { password: PASSWORD } });
    expect(res.status).toBe(200);
  });

  test("the ceiling ends by itself: the counter has a bounded lifetime", async () => {
    const user = await createUser(ctx, "expiry");
    await attempt(user, user.cookie, WRONG);
    const ttl = await ctx.redis.ttl(`rl:reauth-acct:${user.id}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(3600);
    // Simulate the window passing: nothing else is needed to recover.
    await ctx.redis.del(`rl:reauth-acct:${user.id}`);
    await ctx.redis.del(`rl:reauth:${(await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } })).id}`);
    expect(
      (await http(ctx, "POST", "/api/me/export", { cookie: user.cookie, body: { password: PASSWORD } })).status,
    ).toBe(200);
  });

  test("another account is not affected by a blocked one", async () => {
    const victim = await createUser(ctx, "blocked");
    const bystander = await createUser(ctx, "bystander");
    const cookies = [victim.cookie];
    for (let i = 0; i < 4; i++) cookies.push(await login(victim));
    for (let round = 0; round < 5; round++) for (const cookie of cookies) await attempt(victim, cookie, WRONG);
    expect(code(await attempt(victim, victim.cookie, WRONG))).toBe("RATE_LIMITED");
    const res = await http(ctx, "POST", "/api/me/export", { cookie: bystander.cookie, body: { password: PASSWORD } });
    expect(res.status).toBe(200);
  });

  test("the per-session limit still applies and does not block the owner's other session", async () => {
    const user = await createUser(ctx, "persession");
    const other = await login(user);
    for (let i = 0; i < 5; i++) expect(code(await attempt(user, user.cookie, WRONG))).toBe("INVALID_CREDENTIALS");
    expect(code(await attempt(user, user.cookie, WRONG))).toBe("RATE_LIMITED");
    const res = await http(ctx, "POST", "/api/me/export", { cookie: other, body: { password: PASSWORD } });
    expect(res.status).toBe(200);
  });

  test("a correct password clears both counters", async () => {
    const user = await createUser(ctx, "clears");
    for (let i = 0; i < 3; i++) await attempt(user, user.cookie, WRONG);
    expect(
      (await http(ctx, "POST", "/api/me/export", { cookie: user.cookie, body: { password: PASSWORD } })).status,
    ).toBe(200);
    expect(await ctx.redis.exists(`rl:reauth-acct:${user.id}`)).toBe(0);
  });

  test("keys hold only opaque ids, never a password, and deleting the account removes the counter", async () => {
    const user = await createUser(ctx, "keys");
    await attempt(user, user.cookie, WRONG);
    const keys = await ctx.redis.keys("rl:reauth*");
    expect(keys.length).toBeGreaterThanOrEqual(2);
    for (const key of keys) {
      expect(key).toMatch(/^rl:reauth(-acct|-sess-hr)?:[0-9A-Za-z_-]+$/);
      expect(key).not.toContain(WRONG);
      expect(key).not.toContain(PASSWORD);
    }
    const gone = await attempt(user, user.cookie, PASSWORD);
    expect(gone.status).toBeLessThan(300);
    expect(await ctx.redis.exists(`rl:reauth-acct:${user.id}`)).toBe(0);
  });
});
