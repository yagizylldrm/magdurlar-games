import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createPrismaClient } from "@magdurlar/database";
import { ActivityTracker } from "../../src/privacy/activity.ts";
import type { ExecutablePolicy, PolicyId } from "../../src/retention/policies.ts";
import { CUTOFFS, EXECUTABLE_POLICIES } from "../../src/retention/policies.ts";
import { type PolicyReport, runRetention } from "../../src/retention/runner.ts";
import { RetentionScheduler } from "../../src/retention/scheduler.ts";
import { type GameTable, startGame } from "../helpers/game-flow.ts";
import { createUser, emitOk, http, resetState, startTestServer, type TestContext } from "../helpers/server.ts";
import { ALL_GAMES, dumpDatabase } from "./helpers.ts";

const NOW = new Date("2027-06-15T12:00:00.000Z");
const clock = () => NOW;
const DAY = 24 * 60 * 60 * 1000;
const before = (policy: PolicyId, ms = 1) => new Date(CUTOFFS[policy](NOW).getTime() - ms);
const ALL: readonly ExecutablePolicy[] = EXECUTABLE_POLICIES;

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

const report = (reports: PolicyReport[], policy: PolicyId) => {
  const found = reports.find((r) => r.policy === policy);
  if (!found) throw new Error(`no report for ${policy}`);
  return found;
};

async function seedUser(id: string, lastActiveAt = NOW) {
  await ctx.prisma.user.create({
    data: { id, name: id, username: id, email: `${id}@invalid.invalid`, lastActiveAt },
  });
  return id;
}

async function seedSession(userId: string, expiresAt: Date) {
  const token = crypto.randomUUID();
  await ctx.prisma.session.create({ data: { id: token, token, userId, expiresAt } });
  return token;
}

/** A closed room, optionally with one finished game and its events. */
async function seedRoom(ownerId: string, closedAt: Date, game?: { endedAt: Date }) {
  const room = await ctx.prisma.room.create({
    data: { name: "Eski", gameId: "pisti", visibility: "PRIVATE", capacity: 2, ownerId, status: "CLOSED", closedAt },
  });
  if (!game) return { roomId: room.id, gameSessionId: null };
  const session = await ctx.prisma.gameSession.create({
    data: {
      roomId: room.id,
      gameId: "pisti",
      status: "COMPLETED",
      config: {},
      state: {},
      players: [{ seat: 0, roomSeat: 0, userId: ownerId }],
      endedAt: game.endedAt,
    },
  });
  await ctx.prisma.gameEvent.createMany({
    data: [1, 2].map((version) => ({ gameSessionId: session.id, version, type: "action", payload: {} })),
  });
  return { roomId: room.id, gameSessionId: session.id };
}

/** One row on each side of every boundary. */
async function seedBoundaries() {
  const user = await seedUser("u-active");
  await seedSession(user, before("expired_sessions"));
  const keptSession = await seedSession(user, CUTOFFS.expired_sessions(NOW));
  const emptyOld = await seedRoom(user, before("closed_rooms"));
  const emptyNew = await seedRoom(user, CUTOFFS.closed_rooms(NOW));
  const eventsOld = await seedRoom(user, NOW, { endedAt: before("game_events") });
  const eventsNew = await seedRoom(user, NOW, { endedAt: CUTOFFS.game_events(NOW) });
  const historyOld = await seedRoom(user, NOW, { endedAt: before("game_history") });
  const historyNew = await seedRoom(user, NOW, { endedAt: CUTOFFS.game_history(NOW) });
  await seedUser("u-idle", before("inactive_accounts"));
  await seedUser("u-edge", CUTOFFS.inactive_accounts(NOW));
  return { user, keptSession, emptyOld, emptyNew, eventsOld, eventsNew, historyOld, historyNew };
}

describe("retention runs", () => {
  test("dry-run counts each boundary correctly and changes nothing", async () => {
    await seedBoundaries();
    const snapshot = await dumpDatabase(ctx.prisma);
    const reports = await runRetention(ctx.prisma, { now: clock });
    expect(await dumpDatabase(ctx.prisma)).toEqual(snapshot);
    expect(Object.fromEntries(reports.map((r) => [r.policy, r.candidates]))).toEqual({
      expired_sessions: 1,
      closed_rooms: 1,
      // eventsOld and both year-old games.
      game_events: 3,
      game_history: 1,
      inactive_accounts: 1,
    });
    expect(reports.every((r) => r.mode === "dry-run" && r.affected === 0)).toBe(true);
  });

  test("execute removes only what is past its cutoff, and a second run finds nothing", async () => {
    const seeded = await seedBoundaries();
    const reports = await runRetention(ctx.prisma, { now: clock, execute: ALL });
    expect(report(reports, "expired_sessions").affected).toBe(1);
    expect(report(reports, "closed_rooms").affected).toBe(1);
    expect(report(reports, "game_history").affected).toBe(1);

    expect((await ctx.prisma.session.findMany()).map((s) => s.token)).toEqual([seeded.keptSession]);
    const rooms = new Set((await ctx.prisma.room.findMany()).map((r) => r.id));
    expect(rooms.has(seeded.emptyOld.roomId)).toBe(false);
    expect(rooms.has(seeded.emptyNew.roomId)).toBe(true);
    const games = new Set((await ctx.prisma.gameSession.findMany()).map((g) => g.id));
    expect(games.has(seeded.historyOld.gameSessionId as string)).toBe(false);
    expect(games.has(seeded.historyNew.gameSessionId as string)).toBe(true);
    const events = async (id: string | null) => ctx.prisma.gameEvent.count({ where: { gameSessionId: id as string } });
    expect(await events(seeded.eventsOld.gameSessionId)).toBe(0);
    expect(await events(seeded.eventsNew.gameSessionId)).toBe(2);
    // Inactive accounts are only ever counted.
    expect(await ctx.prisma.user.count()).toBe(3);

    const settled = await dumpDatabase(ctx.prisma);
    const again = await runRetention(ctx.prisma, { now: clock, execute: ALL });
    expect(again.map((r) => r.affected)).toEqual([0, 0, 0, 0, 0]);
    expect(await dumpDatabase(ctx.prisma)).toEqual(settled);
  });

  test("only the named policies remove anything", async () => {
    await seedBoundaries();
    const games = await ctx.prisma.gameSession.count();
    const events = await ctx.prisma.gameEvent.count();
    const reports = await runRetention(ctx.prisma, { now: clock, execute: ["expired_sessions"] });
    expect(reports.filter((r) => r.mode === "execute").map((r) => r.policy)).toEqual(["expired_sessions"]);
    expect(await ctx.prisma.session.count()).toBe(1);
    expect(await ctx.prisma.gameSession.count()).toBe(games);
    expect(await ctx.prisma.gameEvent.count()).toBe(events);
  });

  test("closed rooms that keep history lose their personal fields; deleting a user cannot cascade into games", async () => {
    const user = await seedUser("u-owner");
    const { roomId } = await seedRoom(user, before("closed_rooms"), { endedAt: NOW });
    await expect((async () => ctx.prisma.room.delete({ where: { id: roomId } }))()).rejects.toThrow();
    await ctx.prisma.user.delete({ where: { id: user } });
    expect(await ctx.prisma.room.findUniqueOrThrow({ where: { id: roomId } })).toMatchObject({ ownerId: null });
    await runRetention(ctx.prisma, { now: clock, execute: ["closed_rooms"] });
    expect(await ctx.prisma.room.findUniqueOrThrow({ where: { id: roomId } })).toMatchObject({ name: "", config: {} });
    expect(await ctx.prisma.gameSession.count()).toBe(1);
    expect(await ctx.prisma.gameEvent.count()).toBe(2);
  });

  test("the database rejects an open room without an owner", async () => {
    const data = { name: "x", gameId: "pisti", visibility: "PRIVATE" as const, capacity: 2 };
    await expect((async () => ctx.prisma.room.create({ data }))()).rejects.toThrow(/room_open_has_owner/);
  });

  test("an interrupted run resumes where it stopped", async () => {
    const user = await seedUser("u-many");
    for (let i = 0; i < 5; i++) await seedSession(user, before("expired_sessions"));
    const options = { now: clock, execute: ["expired_sessions"] as const, batchSize: 2, maxBatches: 1 };
    expect(report(await runRetention(ctx.prisma, options), "expired_sessions").affected).toBe(2);
    expect(await ctx.prisma.session.count()).toBe(3);
    const rest = await runRetention(ctx.prisma, { now: clock, execute: ["expired_sessions"], batchSize: 2 });
    expect(report(rest, "expired_sessions")).toMatchObject({ affected: 3, batches: 2 });
  });

  test("a run that cannot take the lock removes nothing", async () => {
    const user = await seedUser("u-lock");
    await seedSession(user, before("expired_sessions"));
    await ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('magdurlar:retention'))::text AS held`;
      const reports = await runRetention(ctx.prisma, { now: clock, execute: ["expired_sessions"] });
      expect(report(reports, "expired_sessions")).toMatchObject({ skipped: true, affected: 0 });
    });
    expect(await ctx.prisma.session.count()).toBe(1);
  });

  test("concurrent runs remove each row once", async () => {
    const user = await seedUser("u-twice");
    for (let i = 0; i < 40; i++) await seedSession(user, before("expired_sessions"));
    const run = () => runRetention(ctx.prisma, { now: clock, execute: ["expired_sessions"], batchSize: 5 });
    const results = await Promise.all([run(), run(), run()]);
    const removed = results.reduce((sum, r) => sum + report(r, "expired_sessions").affected, 0);
    expect(removed + (await ctx.prisma.session.count())).toBe(40);
    await run();
    expect(await ctx.prisma.session.count()).toBe(0);
  });

  test.each(["USER", "ROOM", "GAME_SESSION"] as const)("a %s legal hold keeps the held data", async (type) => {
    const user = await seedUser("u-held", before("inactive_accounts"));
    await seedSession(user, before("expired_sessions"));
    const { roomId, gameSessionId } = await seedRoom(user, before("closed_rooms"), { endedAt: before("game_history") });
    const subjectId = { USER: user, ROOM: roomId, GAME_SESSION: gameSessionId as string }[type];
    await ctx.prisma.legalHold.create({ data: { subjectType: type, subjectId, reference: "case-2" } });
    await runRetention(ctx.prisma, { now: clock, execute: ALL });
    expect(await ctx.prisma.gameSession.count()).toBe(1);
    expect(await ctx.prisma.gameEvent.count()).toBe(2);
    expect(await ctx.prisma.room.findUniqueOrThrow({ where: { id: roomId } })).toMatchObject({
      name: "Eski",
      ownerId: user,
    });
    if (type === "USER") expect(await ctx.prisma.session.count()).toBe(1);
  });

  test("a hold being written while a run starts is respected", async () => {
    const user = await seedUser("u-late-hold");
    const { gameSessionId } = await seedRoom(user, before("closed_rooms"), { endedAt: before("game_history") });
    const written = Promise.withResolvers<void>();
    const commit = Promise.withResolvers<void>();
    const operator = ctx.prisma.$transaction(async (tx) => {
      await tx.legalHold.create({
        data: { subjectType: "GAME_SESSION", subjectId: gameSessionId as string, reference: "case-4" },
      });
      written.resolve();
      await commit.promise;
    });
    await written.promise;
    let finished = false;
    const run = runRetention(ctx.prisma, { now: clock, execute: ["game_history"] }).then((r) => {
      finished = true;
      return r;
    });
    await Bun.sleep(300);
    expect(finished).toBe(false);
    commit.resolve();
    await operator;
    expect(report(await run, "game_history").affected).toBe(0);
    expect(await ctx.prisma.gameSession.count()).toBe(1);
  });

  test("history removal leaves a game another transaction holds", async () => {
    const user = await seedUser("u-busy");
    const busy = await seedRoom(user, NOW, { endedAt: before("game_history") });
    await seedRoom(user, NOW, { endedAt: before("game_history") });
    await ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS held FROM game_session WHERE id = ${busy.gameSessionId}::uuid FOR UPDATE`;
      const reports = await runRetention(ctx.prisma, { now: clock, execute: ["game_history"] });
      expect(report(reports, "game_history").affected).toBe(1);
    });
    expect((await ctx.prisma.gameSession.findMany()).map((g) => g.id)).toEqual([busy.gameSessionId as string]);
  });

  test("one busy game does not use up every history batch", async () => {
    const user = await seedUser("u-cursor");
    for (let i = 0; i < 3; i++) await seedRoom(user, NOW, { endedAt: before("game_history") });
    const [lowest] = await ctx.prisma.gameSession.findMany({ orderBy: { id: "asc" } });
    await ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS held FROM game_session WHERE id = ${lowest?.id}::uuid FOR UPDATE`;
      const reports = await runRetention(ctx.prisma, { now: clock, execute: ["game_history"], batchSize: 1 });
      expect(report(reports, "game_history").affected).toBe(2);
    });
    expect(await ctx.prisma.gameSession.count()).toBe(1);
  });

  test("a hold is respected even when the database defaults to repeatable read", async () => {
    const user = await seedUser("u-isolation");
    const { gameSessionId } = await seedRoom(user, before("closed_rooms"), { endedAt: before("game_history") });
    const url = new URL(ctx.env.DATABASE_URL);
    url.searchParams.set("options", "-c default_transaction_isolation=repeatable\\ read");
    const strict = createPrismaClient(url.toString());
    try {
      const [setting] = await strict.$queryRaw<{ value: string }[]>`
        SELECT current_setting('default_transaction_isolation') AS value`;
      expect(setting?.value).toBe("repeatable read");
      const written = Promise.withResolvers<void>();
      const commit = Promise.withResolvers<void>();
      const operator = ctx.prisma.$transaction(async (tx) => {
        await tx.legalHold.create({
          data: { subjectType: "GAME_SESSION", subjectId: gameSessionId as string, reference: "case-5" },
        });
        written.resolve();
        await commit.promise;
      });
      await written.promise;
      const run = runRetention(strict, { now: clock, execute: ["game_history"] });
      await Bun.sleep(300);
      commit.resolve();
      await operator;
      expect(report(await run, "game_history").affected).toBe(0);
      expect(await ctx.prisma.gameSession.count()).toBe(1);
    } finally {
      await strict.$disconnect();
    }
  });

  test.each(ALL_GAMES)("$gameId: a running game survives every policy, however old it looks", async (game) => {
    const t = await startGame(ctx, game.gameId, game.players);
    tables.push(t);
    await ctx.prisma.$executeRaw`UPDATE game_session SET "createdAt" = '2000-01-01', "updatedAt" = '2000-01-01'`;
    await ctx.prisma.$executeRaw`UPDATE room SET "createdAt" = '2000-01-01', "updatedAt" = '2000-01-01'`;
    const snapshot = await dumpDatabase(ctx.prisma);
    // The wall clock: today's sessions are valid.
    await runRetention(ctx.prisma, { execute: ALL });
    expect(await dumpDatabase(ctx.prisma)).toEqual(snapshot);
    for (const seat of t.seats) {
      expect((await seat.socket.emitWithAck("game:sync", {})).ok).toBe(true);
    }
  });

  test("a finished game in an open room still syncs after its events are purged", async () => {
    const t = await startGame<{ seat: number | null }>(ctx, "dama", 2);
    tables.push(t as GameTable<unknown>);
    await t.actOk(0, { type: "resign" });
    const seen = await t.sync(1);
    const later = new Date(Date.now() + 400 * DAY);
    const reports = await runRetention(ctx.prisma, { now: () => later, execute: ["game_events", "game_history"] });
    expect(report(reports, "game_events").affected).toBeGreaterThan(0);
    // History is kept while the room is still open.
    expect(report(reports, "game_history").affected).toBe(0);
    expect(await ctx.prisma.gameEvent.count()).toBe(0);
    expect(await t.sync(1)).toEqual(seen);
    const [owner] = t.seats;
    await emitOk(owner?.socket as never, "room:setReady", { ready: true });
  });

  test("inactive candidates exclude accounts with a valid session or a seat", async () => {
    const old = before("inactive_accounts");
    await seedUser("u-gone", old);
    await seedSession(await seedUser("u-signed-in", old), new Date(NOW.getTime() + DAY));
    await seedSession(await seedUser("u-expired", old), before("expired_sessions"));
    const reports = await runRetention(ctx.prisma, { now: clock });
    expect(report(reports, "inactive_accounts").candidates).toBe(2);
  });

  test("the scheduler stays non-destructive unless the mode is execute", async () => {
    const user = await seedUser("u-sched");
    await seedSession(user, new Date(Date.now() - 2 * DAY));
    const log = ctx.server.app.log;
    const make = (mode: "dry-run" | "execute") =>
      new RetentionScheduler(
        ctx.prisma,
        { RETENTION_MODE: mode, RETENTION_EXECUTE_POLICIES: ["expired_sessions"], RETENTION_INTERVAL_MIN: 60 },
        log,
      );
    await make("dry-run").runOnce();
    expect(await ctx.prisma.session.count()).toBe(1);
    await make("execute").runOnce();
    expect(await ctx.prisma.session.count()).toBe(0);
  });
});

describe("activity tracking", () => {
  const read = (id: string) => ctx.prisma.user.findUniqueOrThrow({ where: { id } });

  test("writes at most once a day and leaves updatedAt alone", async () => {
    const start = new Date("2027-01-01T00:00:00.000Z");
    const id = await seedUser("u-touch", start);
    const original = await read(id);
    let at = start.getTime() + 23 * 60 * 60 * 1000;
    const tracker = new ActivityTracker(ctx.prisma, ctx.server.app.log, () => at);
    await tracker.touch(id);
    expect((await read(id)).lastActiveAt).toEqual(start);
    at = start.getTime() + 25 * 60 * 60 * 1000;
    await tracker.touch(id);
    expect(await read(id)).toEqual({ ...original, lastActiveAt: new Date(at) });
  });

  test("a signed-in request counts; an anonymous one does not", async () => {
    const user = await createUser(ctx, "visitor");
    const old = new Date("2020-01-01T00:00:00.000Z");
    await ctx.prisma.user.update({ where: { id: user.id }, data: { lastActiveAt: old } });
    await http(ctx, "GET", "/api/config");
    expect((await read(user.id)).lastActiveAt).toEqual(old);
    const login = await http(ctx, "POST", "/api/login", {
      body: { username: user.username, password: "correct-horse-battery" },
    });
    expect(login.status).toBe(200);
    expect((await read(user.id)).lastActiveAt.getTime()).toBeGreaterThan(old.getTime());
  });

  test("new accounts start as active now", async () => {
    const user = await createUser(ctx, "fresh");
    expect(Date.now() - (await read(user.id)).lastActiveAt.getTime()).toBeLessThan(60_000);
  });
});
