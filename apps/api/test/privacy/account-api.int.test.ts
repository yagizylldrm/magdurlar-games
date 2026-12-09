import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { AccountExportSchema, type DeletionPreview, type SessionListItem } from "@magdurlar/shared";
import type { TavlaView } from "@magdurlar/shared/games/tavla";
import { createAppServer } from "../../src/app.ts";
import { ledgerHash } from "../../src/privacy/account-lifecycle.ts";
import { buildAccountExport } from "../../src/privacy/export.ts";
import { exportLedger, LedgerFileSchema, replayLedger, signLedgerBody } from "../../src/privacy/ledger.ts";
import { type GameTable, startGame, until } from "../helpers/game-flow.ts";
import {
  connectSocket,
  cookieHeader,
  createUser,
  emit,
  emitOk,
  freshIp,
  http,
  LEGAL_OK,
  resetState,
  startTestServer,
  TEST_ORIGIN,
  type TestContext,
  type TestUser,
  waitForDisconnect,
} from "../helpers/server.ts";
import { ALL_GAMES, draftOneStep, dumpDatabase } from "./helpers.ts";

const PASSWORD = "correct-horse-battery";
let ctx: TestContext;
const tables: GameTable<unknown>[] = [];

beforeAll(async () => {
  ctx = await startTestServer();
});
afterAll(async () => {
  await ctx.stop();
});
beforeEach(async () => {
  await resetState(ctx);
});
afterEach(() => {
  for (const t of tables.splice(0)) t.close();
});

async function table<View = unknown>(gameId: string, players: number): Promise<GameTable<View>> {
  const t = await startGame<View>(ctx, gameId, players);
  tables.push(t as GameTable<unknown>);
  return t;
}

async function login(user: TestUser, userAgent?: string): Promise<string> {
  const res = await fetch(`${ctx.baseUrl}/api/login`, {
    method: "POST",
    headers: {
      origin: TEST_ORIGIN,
      "content-type": "application/json",
      "x-forwarded-for": freshIp(),
      ...(userAgent ? { "user-agent": userAgent } : {}),
    },
    body: JSON.stringify({ username: user.username, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return cookieHeader(res.headers.getSetCookie());
}

const listSessions = async (cookie: string) =>
  (await http<{ sessions: SessionListItem[] }>(ctx, "GET", "/api/me/sessions", { cookie })).body.sessions;
const me = async (cookie: string) => (await http(ctx, "GET", "/api/me", { cookie })).status;
const errorOf = (body: unknown) => (body as { error: { code: string; message: string } }).error;
const post = (user: { cookie: string }, path: string, body: unknown) =>
  http(ctx, "POST", path, { cookie: user.cookie, body });
const remove = (user: TestUser) => post(user, "/api/me/delete", { password: PASSWORD, confirmation: user.username });

describe("sessions", () => {
  test("lists only your own, marks the current one and never returns a token", async () => {
    const user = await createUser(ctx, "sess");
    const stranger = await createUser(ctx, "stranger");
    await login(user, "OtherDevice/1.0");
    const sessions = await listSessions(user.cookie);
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    expect(sessions.map((s) => s.userAgent)).toContain("OtherDevice/1.0");
    const rows = await ctx.prisma.session.findMany();
    const text = JSON.stringify(sessions);
    for (const row of rows) expect(text).not.toContain(row.token);
    for (const s of await listSessions(stranger.cookie)) expect(sessions.map((x) => x.id)).not.toContain(s.id);
    expect((await http(ctx, "GET", "/api/me/sessions")).status).toBe(401);
  });

  test("revoking a device ends its sockets and later actions", async () => {
    const user = await createUser(ctx, "revoker");
    const otherCookie = await login(user);
    const sockets = [await connectSocket(ctx, otherCookie), await connectSocket(ctx, otherCookie)];
    const keep = await connectSocket(ctx, user.cookie);
    const target = (await listSessions(user.cookie)).find((s) => !s.current) as SessionListItem;
    const gone = sockets.map((s) => waitForDisconnect(s));

    const res = await http(ctx, "DELETE", `/api/me/sessions/${target.id}`, { cookie: user.cookie });
    expect(res.status).toBe(204);
    await Promise.all(gone);
    expect(await me(otherCookie)).toBe(401);
    await expect(connectSocket(ctx, otherCookie)).rejects.toThrow();
    expect(keep.connected).toBe(true);
    await emitOk(keep, "room:sync", {});
    keep.close();
  });

  test("another user's session id is untouched and answered the same as an unknown one", async () => {
    const user = await createUser(ctx, "idor");
    const victim = await createUser(ctx, "victim");
    const [session] = await listSessions(victim.cookie);
    for (const id of [session?.id, "does-not-exist"]) {
      expect((await http(ctx, "DELETE", `/api/me/sessions/${id}`, { cookie: user.cookie })).status).toBe(204);
    }
    expect(await me(victim.cookie)).toBe(200);
    const [own] = await listSessions(user.cookie);
    expect((await http(ctx, "DELETE", `/api/me/sessions/${own?.id}`, { cookie: user.cookie })).status).toBe(400);
  });

  test("two devices signing each other out at once leave exactly one signed in", async () => {
    const user = await createUser(ctx, "duel");
    const other = await login(user);
    const revoke = (cookie: string) => http(ctx, "POST", "/api/me/sessions/revoke-others", { cookie });
    const results = await Promise.all([revoke(user.cookie), revoke(other)]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 401]);
    expect([await me(user.cookie), await me(other)].sort()).toEqual([200, 401]);
  });

  test("expired sessions are not listed", async () => {
    const user = await createUser(ctx, "expiry");
    await login(user);
    const target = (await listSessions(user.cookie)).find((s) => !s.current) as SessionListItem;
    await ctx.prisma.session.update({ where: { id: target.id }, data: { expiresAt: new Date(0) } });
    expect(await listSessions(user.cookie)).toHaveLength(1);
  });
});

describe("sensitive requests", () => {
  const sensitive = (user: TestUser, password: string) =>
    [
      ["/api/me/username", { username: "brandnewname", password }],
      ["/api/me/export", { password }],
      ["/api/me/delete", { password, confirmation: user.username }],
      ["/api/me/password", { currentPassword: password, newPassword: "another-long-password" }],
    ] as const;

  test("need the right password, a session and our origin, and change nothing otherwise", async () => {
    const user = await createUser(ctx, "guarded");
    const before = await dumpDatabase(ctx.prisma);
    for (const [path, body] of sensitive(user, "wrong-password-x")) {
      const res = await post(user, path, body);
      expect([path, res.status]).toEqual([path, 401]);
      expect(errorOf(res.body).code).toBe("INVALID_CREDENTIALS");
    }
    for (const [path, body] of sensitive(user, PASSWORD)) {
      expect((await http(ctx, "POST", path, { body })).status).toBe(401);
      const foreign = await http(ctx, "POST", path, { body, cookie: user.cookie, origin: "https://evil.test" });
      expect([path, foreign.status]).toEqual([path, 403]);
    }
    expect(await dumpDatabase(ctx.prisma)).toEqual(before);
  });

  test("password guesses are limited per session, and cannot lock out another device", async () => {
    const user = await createUser(ctx, "guess");
    const owner = await login(user);
    for (let i = 0; i < 5; i++) {
      expect((await post(user, "/api/me/export", { password: "wrong-password-x" })).status).toBe(401);
    }
    for (const [path, body] of sensitive(user, PASSWORD)) {
      expect([path, (await post(user, path, body)).status]).toEqual([path, 429]);
    }
    const [path, body] = sensitive(user, PASSWORD)[3];
    expect((await post({ cookie: owner }, path, body)).status).toBe(204);
    expect(await me(user.cookie)).toBe(401);
  });

  test("API responses are never cacheable", async () => {
    const user = await createUser(ctx, "nocache");
    for (const path of ["/api/me", "/api/me/sessions", "/api/me/deletion-preview", "/api/nope"]) {
      const res = await fetch(`${ctx.baseUrl}${path}`, { headers: { cookie: user.cookie } });
      expect([path, res.headers.get("cache-control")]).toEqual([path, "no-store"]);
    }
  });

  test("passwords never reach the log", async () => {
    const lines: string[] = [];
    const env = { ...ctx.env, LOG_LEVEL: "trace" as const };
    const server = await createAppServer({
      env,
      prisma: ctx.prisma,
      redis: ctx.redis,
      logger: { stream: { write: (line: string) => lines.push(line) } },
    });
    const baseUrl = await server.listen();
    try {
      const user = await createUser({ baseUrl }, "logged");
      const send = (path: string, body: unknown) => http({ baseUrl }, "POST", path, { cookie: user.cookie, body });
      await send("/api/me/export", { password: "secret-guess-one" });
      await send("/api/me/export", { password: "secret-guess-two", extra: "secret-extra" });
      await send("/api/me/export", { password: PASSWORD });
      await send("/api/me/delete", { password: PASSWORD, confirmation: user.username });
      const log = lines.join("");
      expect(lines.length).toBeGreaterThan(0);
      for (const secret of ["secret-guess", "secret-extra", PASSWORD, user.cookie.split("=")[1] as string]) {
        expect(log).not.toContain(secret);
      }
    } finally {
      await server.close();
    }
  });
});

describe("username change", () => {
  const rename = (user: TestUser, username: string) => post(user, "/api/me/username", { username, password: PASSWORD });

  test("keeps the account, its sessions and history; sign-in moves to the new name", async () => {
    const t = await table("pisti", 2);
    const [a, b] = t.seats.map((s) => s.user) as [TestUser, TestUser];
    const seen: string[] = [];
    t.seats[1]?.socket.on("room:state", (room) => seen.push(...(room?.members.map((m) => m.username) ?? [])));
    expect((await rename(a, "yeni_ad")).status).toBe(200);
    await until(() => seen.includes("yeni_ad"));
    expect(await me(a.cookie)).toBe(200);
    expect((await http(ctx, "POST", "/api/login", { body: { username: "yeni_ad", password: PASSWORD } })).status).toBe(
      200,
    );
    expect((await http(ctx, "POST", "/api/login", { body: { username: a.username, password: PASSWORD } })).status).toBe(
      401,
    );
    const game = await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: t.gameSessionId } });
    expect(JSON.stringify(game.players)).toContain(a.id);
    expect(await me(b.cookie)).toBe(200);
  });

  test("taken and reserved names get one generic answer; invalid ones are rejected", async () => {
    const user = await createUser(ctx, "renamer");
    const holder = await createUser(ctx, "holder");
    const taken = await rename(user, holder.username.toUpperCase());
    expect(taken.status).toBe(409);
    expect(errorOf(taken.body).code).toBe("USERNAME_TAKEN");
    expect((await rename(user, "a")).status).toBe(400);
    expect((await rename(user, "has space")).status).toBe(400);
  });

  test("two accounts racing for one name: one wins, nobody gets a server error", async () => {
    const a = await createUser(ctx, "racea");
    const b = await createUser(ctx, "raceb");
    const results = await Promise.all([rename(a, "prize"), rename(b, "prize")]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});

describe("export", () => {
  test.each(ALL_GAMES)("$gameId: contains your participation and nothing hidden or about others", async (game) => {
    const t = await table(game.gameId, game.players);
    const [first, ...others] = t.seats.map((s) => s.user) as [TestUser, ...TestUser[]];
    const res = await post(first, "/api/me/export", { password: PASSWORD });
    expect(res.status).toBe(200);
    const data = AccountExportSchema.parse(res.body);
    expect(data.complete).toBe(true);
    expect(data.games).toHaveLength(1);
    expect(data.games[0]).toMatchObject({ gameId: game.gameId, status: "ACTIVE", seat: 0, outcome: null });
    const text = JSON.stringify(data);
    for (const other of others) {
      for (const value of [other.id, other.username, other.displayName]) expect(text).not.toContain(`"${value}"`);
    }
    const rows = await ctx.prisma.session.findMany();
    const secrets = await ctx.prisma.account.findMany();
    for (const row of rows) expect(text).not.toContain(row.token);
    for (const row of secrets) expect(text).not.toContain(row.password as string);
    // Nothing from the stored game: neither its id nor any state or event field.
    expect(text).not.toContain(t.gameSessionId);
    expect(text).not.toMatch(/"(state|payload|hand|hands|deck|stock|pile|wall|tiles|dice|rng|events)"/);
  });

  test("reports your own result for finished games", async () => {
    const t = await table("satranc", 2);
    await t.actOk(0, { type: "resign" });
    const loser = await buildAccountExport(ctx.prisma, t.seats[0]?.user.id as string, "none");
    const winner = await buildAccountExport(ctx.prisma, t.seats[1]?.user.id as string, "none");
    expect(loser.games[0]?.outcome?.won).toBe(false);
    expect(winner.games[0]?.outcome?.won).toBe(true);
  });

  test("is an attachment, uncached, and limited per hour", async () => {
    const user = await createUser(ctx, "dl");
    const send = () =>
      fetch(`${ctx.baseUrl}/api/me/export`, {
        method: "POST",
        headers: {
          origin: TEST_ORIGIN,
          cookie: user.cookie,
          "content-type": "application/json",
          "x-forwarded-for": freshIp(),
        },
        body: JSON.stringify({ password: PASSWORD }),
      });
    const res = await send();
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
  });

  test("a large history is paged and says when it was cut", async () => {
    const t = await table("satranc", 2);
    await t.actOk(0, { type: "resign" });
    const userId = t.seats[0]?.user.id as string;
    await ctx.prisma.$executeRaw`
      INSERT INTO game_session (id, "roomId", "gameId", status, config, players, state, version, outcome, "createdAt", "endedAt", "updatedAt")
      SELECT gen_random_uuid(), "roomId", "gameId", status, config, players, state, version, outcome, "createdAt", "endedAt", "updatedAt"
      FROM game_session, generate_series(1, 2500) n WHERE id = ${t.gameSessionId}`;
    const all = await buildAccountExport(ctx.prisma, userId, "none");
    expect([all.games.length, all.complete]).toEqual([2501, true]);
    const cut = await buildAccountExport(ctx.prisma, userId, "none", { gameLimit: 1200 });
    expect([cut.games.length, cut.complete]).toEqual([1200, false]);
  });
});

describe("deletion", () => {
  test("needs the typed username as confirmation", async () => {
    const user = await createUser(ctx, "confirm");
    const res = await post(user, "/api/me/delete", { password: PASSWORD, confirmation: "someoneelse" });
    expect(res.status).toBe(400);
    expect(await me(user.cookie)).toBe(200);
  });

  test("deletes, clears the cookie and ends every device", async () => {
    const user = await createUser(ctx, "bye");
    const otherCookie = await login(user);
    const sockets = [await connectSocket(ctx, user.cookie), await connectSocket(ctx, otherCookie)];
    const gone = sockets.map((s) => waitForDisconnect(s));
    expect((await post(user, "/api/me/export", { password: PASSWORD })).status).toBe(200);
    const res = await remove(user);
    expect(res.status).toBe(200);
    await Bun.sleep(100);
    expect(await ctx.redis.keys(`*${user.id}*`)).toEqual([]);
    expect(res.body).toEqual({ status: "deleted" });
    expect(res.cookies.join(";")).toContain("session_token=;");
    await Promise.all(gone);
    expect(await me(otherCookie)).toBe(401);
    expect(await ctx.prisma.user.count({ where: { id: user.id } })).toBe(0);
    expect(await ctx.prisma.accountDeletion.count()).toBe(1);
  });

  test("two requests at once delete once and neither fails with a server error", async () => {
    const user = await createUser(ctx, "twice");
    const results = await Promise.all([remove(user), remove(user)]);
    expect(results.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    for (const r of results) expect([200, 401]).toContain(r.status);
    expect(await ctx.prisma.accountDeletion.count()).toBe(1);
  });

  test("a legal hold answers without giving any reason and keeps everything", async () => {
    const t = await table("pisti", 2);
    const [a, b] = t.seats.map((s) => s.user) as [TestUser, TestUser];
    await ctx.prisma.legalHold.create({ data: { subjectType: "USER", subjectId: b.id, reference: "case-4711" } });
    const before = await dumpDatabase(ctx.prisma);
    const res = await remove(a);
    expect(res.status).toBe(409);
    expect(errorOf(res.body).code).toBe("DELETION_RESTRICTED");
    expect(JSON.stringify(res.body)).not.toMatch(/case-4711|hold|bekletme|hukuk|oyuncu/i);
    expect(await dumpDatabase(ctx.prisma)).toEqual(before);
  });

  test("a failed transaction is reported as failure and changes nothing", async () => {
    const user = await createUser(ctx, "broken");
    const before = await dumpDatabase(ctx.prisma);
    await ctx.prisma.$executeRawUnsafe(`
      CREATE FUNCTION p6c_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'p6c'; END $$`);
    await ctx.prisma.$executeRawUnsafe(
      `CREATE TRIGGER p6c_fail BEFORE DELETE ON "user" FOR EACH ROW EXECUTE FUNCTION p6c_fail()`,
    );
    try {
      const res = await remove(user);
      expect(res.status).toBe(503);
      expect(errorOf(res.body).code).toBe("DELETION_FAILED");
      expect(res.cookies.join(";")).not.toContain("session_token=;");
    } finally {
      await ctx.prisma.$executeRawUnsafe(`DROP TRIGGER p6c_fail ON "user"`);
      await ctx.prisma.$executeRawUnsafe("DROP FUNCTION p6c_fail()");
    }
    expect(await dumpDatabase(ctx.prisma)).toEqual(before);
    expect(await me(user.cookie)).toBe(200);
    expect((await remove(user)).status).toBe(200);
  });

  test("preview describes the table before you confirm", async () => {
    const t = await table("pisti", 2);
    const preview = async (u: TestUser) =>
      (await http<DeletionPreview>(ctx, "GET", "/api/me/deletion-preview", { cookie: u.cookie })).body.room;
    const owner = t.seats.find((s) => s.user.id === t.room.ownerId)?.user as TestUser;
    expect(await preview(owner)).toEqual({ name: "Test Masası", inGame: true, isOwner: true, otherPlayers: 1 });
    expect(await preview(await createUser(ctx, "idle"))).toBeNull();
  });

  test("an unconfirmed Tavla draft is discarded with the game", async () => {
    const t = await table<TavlaView>("tavla", 2);
    await draftOneStep(t);
    const turn = t.seats[0]?.latest?.view.turn as number;
    const mover = t.seats[turn] as (typeof t.seats)[number];
    expect((await t.sync(turn))?.view.draft?.moves).toHaveLength(1);
    const before = await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: t.gameSessionId } });
    expect((await remove(mover.user)).status).toBe(200);
    const after = await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: t.gameSessionId } });
    expect(after.status).toBe("ABORTED");
    expect(after.state).toEqual(before.state);
  });

  test("deleting while disconnected works and a reconnect is refused", async () => {
    const t = await table("dama", 2);
    const gone = t.seats[0] as (typeof t.seats)[number];
    gone.socket.close();
    expect((await remove(gone.user)).status).toBe(200);
    await expect(connectSocket(ctx, gone.user.cookie)).rejects.toThrow();
  });

  test.each([
    ["active game", false],
    ["finished game", true],
  ])("other players' open screens drop the old identity (%s)", async (_name, finishFirst) => {
    const t = await table("satranc", 2);
    const gone = t.seats.find((s) => s.user.id === t.room.ownerId) as (typeof t.seats)[number];
    const stays = t.seats.find((s) => s !== gone) as (typeof t.seats)[number];
    await emitOk(stays.socket, "room:sync", {});
    if (finishFirst) await t.actOk(gone.seat, { type: "resign" });
    const rooms: string[] = [];
    stays.socket.on("room:state", (room) => rooms.push(JSON.stringify(room)));
    const seen = stays.pushes.length;

    expect((await remove(gone.user)).status).toBe(200);
    await until(() => stays.pushes.length > seen && rooms.length > 0);
    await until(() => stays.latest?.players.every((p) => p.userId !== gone.user.id) === true);

    const fresh = await emit(stays.socket, "game:sync", {});
    const room = await emit(stays.socket, "room:sync", {});
    for (const payload of [stays.latest, rooms.at(-1), fresh, room]) {
      const text = JSON.stringify(payload);
      for (const value of [gone.user.id, gone.user.username, gone.user.displayName, "Test Masası"]) {
        expect(text).not.toContain(value);
      }
    }
    expect(stays.latest?.seat).toBe(stays.seat);
  });
});

describe("with registration closed", () => {
  test("existing users sign in and use every privacy function; nobody new can register", async () => {
    const user = await createUser(ctx, "closed");
    const closed = await startTestServer({ REGISTRATION_MODE: "closed" });
    try {
      const register = await http(closed, "POST", "/api/register", {
        body: { username: "latecomer", displayName: "L", password: PASSWORD, ...LEGAL_OK },
      });
      expect(register.status).toBe(403);
      expect(await closed.prisma.user.count({ where: { username: "latecomer" } })).toBe(0);
      const signedIn = await http(closed, "POST", "/api/login", {
        body: { username: user.username, password: PASSWORD },
      });
      expect(signedIn.status).toBe(200);
      const call = (method: string, path: string, body?: unknown) =>
        http(closed, method, path, { cookie: user.cookie, body });
      expect((await call("GET", "/api/me/sessions")).status).toBe(200);
      expect((await call("POST", "/api/me/export", { password: PASSWORD })).status).toBe(200);
      const socket = await connectSocket(closed, user.cookie);
      const room = await emitOk<{ code: string }>(socket, "room:create", {
        name: "Kapalı",
        gameId: "pisti",
        visibility: "PRIVATE",
        capacity: 2,
        gameConfig: {},
      });
      const guest = await connectSocket(closed, cookieHeader(signedIn.cookies));
      await emitOk(guest, "room:sync", {});
      expect(room.code).toHaveLength(6);
      const deleted = await call("POST", "/api/me/delete", { password: PASSWORD, confirmation: user.username });
      expect(deleted.status).toBe(200);
      socket.close();
      guest.close();
    } finally {
      await closed.stop();
    }
  });
});

describe("review fixes", () => {
  const hold = (userId: string) =>
    ctx.prisma.legalHold.create({ data: { subjectType: "USER", subjectId: userId, reference: "r" } });

  test("a session revoked before the erasure runs cannot delete the account", async () => {
    const user = await createUser(ctx, "late");
    const [session] = await listSessions(user.cookie);
    await ctx.prisma.session.delete({ where: { id: session?.id as string } });
    expect(await ctx.server.accounts.deleteAccount(user.id, { sessionId: session?.id as string })).toBe("revoked");
    expect(await ctx.prisma.user.count({ where: { id: user.id } })).toBe(1);
  });

  test.each(["revoke one", "revoke others", "sign out", "password change"])(
    "held account, %s: the session stops working but its record is kept",
    async (how) => {
      const user = await createUser(ctx, "kept");
      const other = await login(user, "Evidence/1.0");
      await hold(user.id);
      const target = (await listSessions(user.cookie)).find((s) => !s.current) as SessionListItem;
      const socket = await connectSocket(ctx, other);
      const gone = waitForDisconnect(socket);
      if (how === "revoke one") await http(ctx, "DELETE", `/api/me/sessions/${target.id}`, { cookie: user.cookie });
      if (how === "revoke others") await post(user, "/api/me/sessions/revoke-others", undefined);
      if (how === "sign out") await http(ctx, "POST", "/api/logout", { cookie: other });
      let mine = user.cookie;
      if (how === "password change") {
        const res = await post(user, "/api/me/password", {
          currentPassword: PASSWORD,
          newPassword: "another-long-password",
        });
        expect(res.status).toBe(204);
        // A copy of the old cookie is dead even for a held account; the browser got a new one.
        expect(await me(user.cookie)).toBe(401);
        mine = cookieHeader(res.cookies);
      }
      await gone;
      expect(await me(other)).toBe(401);
      expect(await me(mine)).toBe(200);
      const row = await ctx.prisma.session.findUniqueOrThrow({ where: { id: target.id } });
      expect(row.userAgent).toBe("Evidence/1.0");
      expect(row.expiresAt.getTime()).toBeLessThan(Date.now());
      expect(await listSessions(mine)).toHaveLength(1);
    },
  );

  test("no sign-in with the old password survives a concurrent password change", async () => {
    const user = await createUser(ctx, "rotate");
    const signIn = () => http(ctx, "POST", "/api/login", { body: { username: user.username, password: PASSWORD } });
    const [first, change, ...rest] = await Promise.all([
      signIn(),
      post(user, "/api/me/password", { currentPassword: PASSWORD, newPassword: "another-long-password" }),
      signIn(),
      signIn(),
      signIn(),
    ]);
    expect(change?.status).toBe(204);
    for (const attempt of [first, ...rest]) {
      if (attempt?.status === 200) expect(await me(cookieHeader(attempt.cookies))).toBe(401);
    }
    expect(await ctx.prisma.session.count({ where: { userId: user.id } })).toBe(1);
  });

  test("nothing ends the rotating session's sockets before the new cookie is out", async () => {
    const user = await createUser(ctx, "sweep");
    const socket = await connectSocket(ctx, user.cookie);
    const ended: unknown[] = [];
    const dropped: string[] = [];
    socket.on("session:ended", (e) => ended.push(e));
    socket.on("disconnect", (reason) => dropped.push(reason));
    const row = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
    const done = ctx.server.realtime.beginRotation(row.id);
    await ctx.prisma.session.delete({ where: { id: row.id } });
    await ctx.server.realtime.revalidateAll();
    await Bun.sleep(100);
    expect([ended, dropped]).toEqual([[], []]);
    done(true);
    await until(() => dropped.length === 1);
    expect([ended, dropped]).toEqual([[], ["transport close"]]);
    socket.close();
  });

  test("a restore cannot lose a legal hold placed after the backup", async () => {
    const gone = await createUser(ctx, "ledger");
    expect((await remove(gone)).status).toBe(200);
    const kept = await createUser(ctx, "heldlater");
    await hold(kept.id);
    const exported = LedgerFileSchema.parse(await exportLedger(ctx.prisma, ctx.env.DELETION_LEDGER_KEY));
    // As after restoring an older backup: no hold, and the held user's later deletion is in the ledger.
    await ctx.prisma.legalHold.deleteMany();
    const file = signLedgerBody(ctx.env.DELETION_LEDGER_KEY, {
      ...exported,
      entries: [
        ...exported.entries,
        { userIdHmac: ledgerHash(ctx.env.DELETION_LEDGER_KEY, kept.id), deletedAt: new Date().toISOString() },
      ],
    });
    const result = await replayLedger(ctx.prisma, ctx.server.accounts, ctx.env.DELETION_LEDGER_KEY, file);
    expect(result).toMatchObject({ deleted: 0, held: 1 });
    expect(await ctx.prisma.legalHold.count()).toBe(1);
    expect(await ctx.prisma.user.count({ where: { id: kept.id } })).toBe(1);

    // Lifted afterwards: replaying the same file must not impose it again, so the erasure now goes through.
    await ctx.prisma.legalHold.updateMany({ data: { releasedAt: new Date() } });
    const again = await replayLedger(ctx.prisma, ctx.server.accounts, ctx.env.DELETION_LEDGER_KEY, file);
    expect(again).toMatchObject({ deleted: 1, held: 0 });
  });
});
