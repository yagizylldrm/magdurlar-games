import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  connectSocket,
  cookieHeader,
  createUser,
  emit,
  errorCode,
  freshIp,
  http,
  resetState,
  startTestServer,
  type TestContext,
  waitForDisconnect,
} from "./helpers/server.ts";

const PASSWORD = "correct-horse-battery";
const NEXT = "another-long-password";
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

async function signIn(username: string, password = PASSWORD): Promise<string> {
  const res = await http(ctx, "POST", "/api/login", { body: { username, password }, ip: freshIp() });
  expect(res.status).toBe(200);
  return cookieHeader(res.cookies);
}

describe("session refresh against revocation", () => {
  test("a refresh that overlaps a revocation never revives the session", async () => {
    const day = 24 * 60 * 60 * 1000;
    for (let round = 0; round < 5; round++) {
      const user = await createUser(ctx, `race${round}`);
      const victim = await signIn(user.username);
      // Old enough that every read wants to extend it.
      await ctx.prisma.session.updateMany({
        where: { userId: user.id },
        data: { expiresAt: new Date(Date.now() + 28 * day) },
      });
      const readers = Array.from({ length: 12 }, () => http<unknown>(ctx, "GET", "/api/me", { cookie: victim }));
      const revoke = http(ctx, "POST", "/api/logout", { cookie: victim });
      const results = await Promise.all([...readers, revoke]);
      // Only ordinary outcomes: never a server error, and the logout itself succeeds.
      for (const r of results.slice(0, 12)) expect([200, 401]).toContain(r.status);
      expect(results[12]?.status).toBe(204);
      // Whatever cookies the readers were handed, the session stays gone.
      expect((await http(ctx, "GET", "/api/me", { cookie: victim })).status).toBe(401);
      const stillThere = await ctx.prisma.session.count({ where: { userId: user.id, expiresAt: { gt: new Date() } } });
      expect(stillThere).toBe(1); // only the registration session, which this test never used
      for (const r of results.slice(0, 12)) {
        for (const header of r.cookies) {
          const refreshed = cookieHeader([header]);
          if (refreshed) expect((await http(ctx, "GET", "/api/me", { cookie: refreshed })).status).toBe(401);
        }
      }
    }
  });

  test("a revoked session cannot start new HTTP or socket actions", async () => {
    const user = await createUser(ctx, "revoked");
    const socket = await connectSocket(ctx, user.cookie);
    const gone = waitForDisconnect(socket);
    await ctx.prisma.session.deleteMany({ where: { userId: user.id } });
    expect(
      (await http(ctx, "POST", "/api/me/export", { cookie: user.cookie, body: { password: PASSWORD } })).status,
    ).toBe(401);
    // Either answer is correct: the action is refused, or the server has already dropped the socket before the
    // action arrives (it notices the revocation on its own; on a slow runner it can win this race).
    const outcome = await Promise.race([
      emit(socket, "room:sync", {}).then(
        (reply) => errorCode(reply) ?? "accepted",
        () => "no reply",
      ),
      gone.then(() => "disconnected"),
    ]);
    expect(["UNAUTHENTICATED", "disconnected"]).toContain(outcome);
    await gone;
    await expect(connectSocket(ctx, user.cookie)).rejects.toThrow();
  });
});

describe("password change", () => {
  test("replaces the credential and every old session at once; the browser gets one working replacement", async () => {
    const user = await createUser(ctx, "atomic");
    const second = await signIn(user.username);
    const third = await signIn(user.username);
    const mine = await connectSocket(ctx, user.cookie);
    const elsewhere = await connectSocket(ctx, second);
    const elsewhereGone = waitForDisconnect(elsewhere);
    const res = await http(ctx, "POST", "/api/me/password", {
      cookie: user.cookie,
      body: { currentPassword: PASSWORD, newPassword: NEXT },
    });
    expect(res.status).toBe(204);
    const replacement = cookieHeader(res.cookies);
    expect(replacement).toContain("magdurlar.session_token=");
    // Old cookies: HTTP and sockets refused. The replacement works.
    for (const old of [user.cookie, second, third]) {
      expect((await http(ctx, "GET", "/api/me", { cookie: old })).status).toBe(401);
    }
    await expect(connectSocket(ctx, user.cookie)).rejects.toThrow();
    expect((await http(ctx, "GET", "/api/me", { cookie: replacement })).status).toBe(200);
    (await connectSocket(ctx, replacement)).close();
    await elsewhereGone;
    // Exactly one live session, and the old password is dead.
    expect(await ctx.prisma.session.count({ where: { userId: user.id } })).toBe(1);
    expect(
      (await http(ctx, "POST", "/api/login", { body: { username: user.username, password: PASSWORD }, ip: freshIp() }))
        .status,
    ).toBe(401);
    expect(
      (await http(ctx, "POST", "/api/login", { body: { username: user.username, password: NEXT }, ip: freshIp() }))
        .status,
    ).toBe(200);
    mine.close();
  });

  test("two changes at once: one wins, the other is refused, and no old session survives", async () => {
    const user = await createUser(ctx, "twice");
    const other = await signIn(user.username);
    const [a, b] = await Promise.all([
      http<{ error?: { code: string } }>(ctx, "POST", "/api/me/password", {
        cookie: user.cookie,
        body: { currentPassword: PASSWORD, newPassword: "first-new-password-1" },
      }),
      http<{ error?: { code: string } }>(ctx, "POST", "/api/me/password", {
        cookie: other,
        body: { currentPassword: PASSWORD, newPassword: "second-new-password-2" },
      }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe(204);
    expect(statuses[1]).toBeGreaterThanOrEqual(401);
    const winner = a.status === 204 ? a : b;
    const winnerPassword = a.status === 204 ? "first-new-password-1" : "second-new-password-2";
    const loserPassword = a.status === 204 ? "second-new-password-2" : "first-new-password-1";
    expect(await ctx.prisma.session.count({ where: { userId: user.id } })).toBe(1);
    expect((await http(ctx, "GET", "/api/me", { cookie: cookieHeader(winner.cookies) })).status).toBe(200);
    expect(
      (
        await http(ctx, "POST", "/api/login", {
          body: { username: user.username, password: loserPassword },
          ip: freshIp(),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await http(ctx, "POST", "/api/login", {
          body: { username: user.username, password: winnerPassword },
          ip: freshIp(),
        })
      ).status,
    ).toBe(200);
  });

  test("revoking other sessions at the same time as a password change leaves a consistent account", async () => {
    const user = await createUser(ctx, "mixed");
    const other = await signIn(user.username);
    const results = await Promise.all([
      http(ctx, "POST", "/api/me/password", {
        cookie: user.cookie,
        body: { currentPassword: PASSWORD, newPassword: NEXT },
      }),
      http(ctx, "POST", "/api/me/sessions/revoke-others", { cookie: other }),
    ]);
    for (const r of results) expect([200, 204, 401]).toContain(r.status);
    const live = await ctx.prisma.session.count({ where: { userId: user.id } });
    expect(live).toBeLessThanOrEqual(1);
    const credential = await ctx.prisma.account.findFirstOrThrow({
      where: { userId: user.id, providerId: "credential" },
    });
    expect(credential.password).toBeTruthy();
  });
});

describe("deleted accounts", () => {
  test("cannot reconnect, sign in, or leave state behind", async () => {
    const user = await createUser(ctx, "erased");
    const second = await signIn(user.username);
    const live = await connectSocket(ctx, second);
    const closed = waitForDisconnect(live);
    const del = await http(ctx, "POST", "/api/me/delete", {
      cookie: user.cookie,
      body: { password: PASSWORD, confirmation: user.username },
    });
    expect(del.status).toBe(200);
    await closed;
    await expect(connectSocket(ctx, second)).rejects.toThrow();
    await expect(connectSocket(ctx, user.cookie)).rejects.toThrow();
    expect((await http(ctx, "GET", "/api/me", { cookie: second })).status).toBe(401);
    expect(
      (await http(ctx, "POST", "/api/login", { body: { username: user.username, password: PASSWORD }, ip: freshIp() }))
        .status,
    ).toBe(401);
    expect(await ctx.prisma.user.count({ where: { id: user.id } })).toBe(0);
    expect(await ctx.prisma.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.prisma.account.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.prisma.roomMember.count({ where: { userId: user.id } })).toBe(0);
    // The only Redis residue is windowed, opaque and listed in SECURITY-HARDENING.md.
    for (const pattern of [`rl:reauth-acct:${user.id}`, `rl:export:${user.id}`, `rl:username:${user.id}`]) {
      expect(await ctx.redis.exists(pattern)).toBe(0);
    }
  });
});
