import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approvedRegistry, fictionalOperator } from "./helpers/legal.ts";
import {
  connectSocket,
  cookieHeader,
  createUser,
  emitOk,
  freshIp,
  http,
  LEGAL_OK,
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
      body: { username: "Cagri_1", displayName: "  Çağrı  Öğüt ", password: PASSWORD, ...LEGAL_OK },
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
      body: { username: existing.username.toUpperCase(), displayName: "X", password: PASSWORD, ...LEGAL_OK },
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("USERNAME_TAKEN");
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  test.each([
    [{ username: "ab", displayName: "A", password: PASSWORD, ...LEGAL_OK }],
    [{ username: "İsmail", displayName: "A", password: PASSWORD, ...LEGAL_OK }],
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
      body: { username: "valid_name", displayName: "A", password: PASSWORD, ...LEGAL_OK },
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
        body: { username: `burst${i}`, displayName: "B", password: PASSWORD, ...LEGAL_OK },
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

  test("one address is limited at one account, so repeated failures stop there", async () => {
    const user = await createUser(ctx, "lock");
    const ip = freshIp();
    for (let i = 0; i < 5; i++) {
      const res = await http(ctx, "POST", "/api/login", {
        ip,
        body: { username: user.username, password: "wrong-password-x" },
      });
      expect(res.status).toBe(401);
    }
    const res = await http<ErrorBody>(ctx, "POST", "/api/login", {
      ip,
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

  test("concurrent login attempts from one address cannot exceed the per-account limit", async () => {
    const user = await createUser(ctx, "burst");
    const ip = freshIp();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        http<ErrorBody>(ctx, "POST", "/api/login", {
          ip,
          body: { username: user.username, password: "wrong-password-x" },
        }),
      ),
    );
    expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
    expect(results.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(5);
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
        body: { username: "closed_user", displayName: "C", password: PASSWORD, ...LEGAL_OK },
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

  test("closed registration keeps existing accounts and sessions working", async () => {
    const existing = await createUser(ctx, "veteran");
    const friend = await createUser(ctx, "veteran");
    const closed = await startTestServer({ REGISTRATION_MODE: "closed" });
    try {
      expect((await http(closed, "GET", "/api/me", { cookie: existing.cookie })).status).toBe(200);
      const login = await http(closed, "POST", "/api/login", {
        body: { username: existing.username, password: PASSWORD },
      });
      expect(login.status).toBe(200);
      // A private room link still works for accounts that already exist.
      const [host, guest] = await Promise.all([
        connectSocket(closed, existing.cookie),
        connectSocket(closed, friend.cookie),
      ]);
      try {
        const room = await emitOk<{ code: string }>(host, "room:create", {
          name: "Gizli",
          gameId: "pisti",
          visibility: "PRIVATE",
          capacity: 2,
          gameConfig: {},
        });
        await emitOk(guest, "room:join", { code: room.code });
      } finally {
        host.close();
        guest.close();
      }
    } finally {
      await closed.stop();
    }
  });

  test("no route other than /api/register can create an account", async () => {
    const closed = await startTestServer({ REGISTRATION_MODE: "closed" });
    try {
      const body = {
        email: "x@x.invalid",
        name: "X",
        username: "sneaky",
        password: PASSWORD,
      };
      for (const path of ["/api/auth/sign-up/email", "/api/sign-up/email", "/auth/sign-up/email"]) {
        expect((await http(closed, "POST", path, { body })).status).toBe(404);
      }
      expect(await closed.prisma.user.count({ where: { username: "sneaky" } })).toBe(0);
    } finally {
      await closed.stop();
    }
  });

  test("leftover invite settings keep registration closed", async () => {
    const leftover = await startTestServer({ REGISTRATION_MODE: "invite", REGISTRATION_INVITE_CODE: "dostlar-2026" });
    try {
      const res = await http<ErrorBody>(leftover, "POST", "/api/register", {
        body: { username: "invite_user", displayName: "I", password: PASSWORD, ...LEGAL_OK },
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("REGISTRATION_CLOSED");
    } finally {
      await leftover.stop();
    }
  });

  test("production stays closed without the launch approval", async () => {
    const prod = await startTestServer({ NODE_ENV: "production", ENABLE_TEST_GAMES: "false" });
    try {
      const res = await http<ErrorBody>(prod, "POST", "/api/register", {
        body: { username: "early_user", displayName: "E", password: PASSWORD, ...LEGAL_OK },
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("REGISTRATION_CLOSED");
    } finally {
      await prod.stop();
    }
  });

  test("production cookies are Secure", async () => {
    // Opening in production needs the owner's approval AND approved documents with complete operator details.
    const file = join(mkdtempSync(join(tmpdir(), "operator-")), "operator.json");
    writeFileSync(file, JSON.stringify(fictionalOperator()));
    const prod = await startTestServer(
      {
        NODE_ENV: "production",
        ENABLE_TEST_GAMES: "false",
        COMPLIANCE_LAUNCH_APPROVED: "true",
        LEGAL_CONFIG_FILE: file,
      },
      { legalRegistry: approvedRegistry() },
    );
    try {
      const res = await http(prod, "POST", "/api/register", {
        body: { username: "prod_user", displayName: "P", password: PASSWORD, ...prod.legalOk },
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
