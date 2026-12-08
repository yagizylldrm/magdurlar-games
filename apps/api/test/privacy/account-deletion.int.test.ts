import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { TavlaView } from "@magdurlar/shared/games/tavla";
import { AccountLifecycle, ledgerHash } from "../../src/privacy/account-lifecycle.ts";
import { exportLedger, LedgerFileSchema, replayLedger } from "../../src/privacy/ledger.ts";
import { type GameTable, startGame } from "../helpers/game-flow.ts";
import {
  connectSocket,
  createUser,
  emit,
  emitOk,
  http,
  resetState,
  startTestServer,
  type TestContext,
  waitForDisconnect,
} from "../helpers/server.ts";
import { ALL_GAMES, dumpDatabase } from "./helpers.ts";

const KEY = "integration-test-ledger-key-0123456789";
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

const player = <View>(t: GameTable<View>, seat: number) => {
  const p = t.seats[seat];
  if (!p) throw new Error(`no seat ${seat}`);
  return p;
};

/** The seat that created the room. */
const ownerSeat = <View>(t: GameTable<View>) => {
  const owner = t.seats.find((s) => s.user.id === t.room.ownerId);
  if (!owner) throw new Error("no owner seat");
  return owner;
};

async function expectNoTrace(userId: string, username: string): Promise<void> {
  const dump = await dumpDatabase(ctx.prisma);
  for (const [name, rows] of Object.entries(dump)) {
    for (const row of rows) {
      expect(`${name}: ${row.includes(userId)}`).toBe(`${name}: false`);
      expect(`${name}: ${row.includes(`"${username}"`)}`).toBe(`${name}: false`);
    }
  }
}

describe("account erasure with a game running", () => {
  test.each(ALL_GAMES)("$gameId: the game ends by the leave rules and others keep their history", async (game) => {
    const t = await table(game.gameId, game.players);
    const gone = ownerSeat(t);
    const others = t.seats.filter((s) => s !== gone);
    const eventsBefore = await ctx.prisma.gameEvent.count({ where: { gameSessionId: t.gameSessionId } });
    const stateBefore = (await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: t.gameSessionId } })).state;
    const disconnected = waitForDisconnect(gone.socket);

    expect(await ctx.server.accounts.deleteAccount(gone.user.id)).toBe("deleted");
    await disconnected;

    await expectNoTrace(gone.user.id, gone.user.username);
    const session = await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: t.gameSessionId } });
    expect(session.status).toBe("ABORTED");
    expect(session.state).toEqual(stateBefore);
    const ids = (session.players as { userId: string; seat: number }[]).map((p) => p.userId);
    for (const other of others) expect(ids).toContain(other.user.id);
    expect(ids.filter((id) => id.startsWith("deleted:"))).toHaveLength(1);
    expect(await ctx.prisma.gameEvent.count({ where: { gameSessionId: t.gameSessionId } })).toBe(eventsBefore + 1);

    const room = await ctx.prisma.room.findUniqueOrThrow({ where: { id: t.room.id } });
    expect(room.status).toBe("WAITING");
    expect(others.map((o) => o.user.id)).toContain(room.ownerId as string);

    // A remaining player reconnects and still sees the result, from their own projection.
    const survivor = others[0] as (typeof others)[number];
    const socket = await connectSocket(ctx, survivor.user.cookie);
    try {
      const message = await emitOk<{ status: string; seat: number }>(socket, "game:sync", {});
      expect(message).toMatchObject({ status: "ABORTED", seat: survivor.seat });
      expect(JSON.stringify(message)).not.toContain(gone.user.id);
    } finally {
      socket.close();
    }
    expect((await http(ctx, "GET", "/api/me", { cookie: gone.user.cookie })).status).toBe(401);
  });
});

describe("account erasure", () => {
  test("a finished game keeps its outcome; each game gets its own stand-in", async () => {
    const first = await table("dama", 2);
    const gone = player(first, 0);
    const opponent = player(first, 1);
    await first.actOk(1, { type: "resign" });
    await emitOk(gone.socket, "room:leave", {});
    await emitOk(opponent.socket, "room:leave", {});
    const room = await emitOk<{ code: string }>(gone.socket, "room:create", {
      name: "İkinci",
      gameId: "satranc",
      visibility: "PRIVATE",
      capacity: 2,
      gameConfig: {},
    });
    await emitOk(opponent.socket, "room:join", { code: room.code });
    await emitOk(gone.socket, "room:setReady", { ready: true });
    await emitOk(opponent.socket, "room:setReady", { ready: true });
    await emitOk(gone.socket, "room:start", {});
    const before = await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: first.gameSessionId } });

    expect(await ctx.server.accounts.deleteAccount(gone.user.id)).toBe("deleted");

    await expectNoTrace(gone.user.id, gone.user.username);
    const games = await ctx.prisma.gameSession.findMany();
    expect(games).toHaveLength(2);
    const standIns = games.flatMap((g) =>
      (g.players as { userId: string }[]).map((p) => p.userId).filter((id) => id.startsWith("deleted:")),
    );
    expect(new Set(standIns).size).toBe(2);
    const after = games.find((g) => g.id === first.gameSessionId);
    expect(after?.status).toBe("COMPLETED");
    expect(after?.outcome).toEqual(before.outcome);
    expect(await ctx.prisma.user.findUnique({ where: { id: opponent.user.id } })).not.toBeNull();
  });

  test("the sole owner's room closes and loses its name; a second call does nothing", async () => {
    const user = await createUser(ctx, "loner");
    const socket = await connectSocket(ctx, user.cookie);
    await emitOk(socket, "room:create", {
      name: "Benim Odam",
      gameId: "pisti",
      visibility: "PUBLIC",
      capacity: 2,
      gameConfig: {},
    });
    expect(await ctx.server.accounts.deleteAccount(user.id)).toBe("deleted");
    socket.close();
    const [room] = await ctx.prisma.room.findMany();
    expect(room).toMatchObject({ status: "CLOSED", ownerId: null, name: "", code: null });
    expect(await ctx.server.accounts.deleteAccount(user.id)).toBe("not_found");
    expect(await ctx.prisma.accountDeletion.findMany()).toMatchObject([{ userIdHmac: ledgerHash(KEY, user.id) }]);
  });

  test("an active Tavla draft elsewhere is untouched, and a deleted seat's draft ends with the game", async () => {
    const mine = await table<TavlaView>("tavla", 2);
    const theirs = await startGame<TavlaView>(ctx, "tavla", 2, { prefix: "other" });
    tables.push(theirs as GameTable<unknown>);
    for (const t of [mine, theirs]) await draftOneStep(t);
    const untouched = await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: theirs.gameSessionId } });

    await ctx.server.accounts.deleteAccount(player(mine, 0).user.id);

    expect(await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: theirs.gameSessionId } })).toEqual(untouched);
    const turn = (untouched.state as { turn: number }).turn;
    const synced = await theirs.sync(turn);
    expect(synced?.view.draft?.moves).toHaveLength(1);
    await theirs.actOk(turn, { type: "undo" });
  });

  test("concurrent deletes, joins and creates never leave a half-deleted account", async () => {
    for (let round = 0; round < 5; round++) {
      const host = await createUser(ctx, "host");
      const user = await createUser(ctx, "racer");
      const hostSocket = await connectSocket(ctx, host.cookie);
      const socket = await connectSocket(ctx, user.cookie);
      const room = await emitOk<{ code: string; id: string }>(hostSocket, "room:create", {
        name: "Yarış",
        gameId: "pisti",
        visibility: "PRIVATE",
        capacity: 2,
        gameConfig: {},
      });
      const join = emit(socket, "room:join", { code: room.code }).catch(() => null);
      const results = await Promise.all([
        ctx.server.accounts.deleteAccount(user.id),
        ctx.server.accounts.deleteAccount(user.id),
      ]);
      await Promise.race([join, Bun.sleep(1_000)]);
      expect([...results].sort()).toEqual(["deleted", "not_found"]);
      await expectNoTrace(user.id, user.username);
      expect(await ctx.prisma.roomMember.count({ where: { roomId: room.id } })).toBe(1);
      await emitOk(hostSocket, "room:leave", {});
      socket.close();
      hostSocket.close();
    }
  });

  test.each(["USER", "GAME_SESSION", "ROOM"] as const)("a %s legal hold blocks erasure entirely", async (type) => {
    const t = await table("pisti", 2);
    const target = player(t, 0);
    const subjectId = { USER: target.user.id, GAME_SESSION: t.gameSessionId, ROOM: t.room.id }[type];
    const hold = await ctx.prisma.legalHold.create({ data: { subjectType: type, subjectId, reference: "case-1" } });
    const before = await dumpDatabase(ctx.prisma);
    expect(await ctx.server.accounts.deleteAccount(target.user.id)).toBe("held");
    expect(await dumpDatabase(ctx.prisma)).toEqual(before);
    await ctx.prisma.legalHold.update({ where: { id: hold.id }, data: { releasedAt: new Date() } });
    expect(await ctx.server.accounts.deleteAccount(target.user.id)).toBe("deleted");
  });

  test("a hold on anything erasure would change blocks it: a seat, another player's account", async () => {
    const t = await table("pisti", 2);
    const [first, second] = [player(t, 0), player(t, 1)];
    const hold = (subjectType: "USER" | "ROOM", subjectId: string) =>
      ctx.prisma.legalHold.create({ data: { subjectType, subjectId, reference: "case-3" } });
    // The opponent's records in the shared game would be rewritten.
    const opponent = await hold("USER", second.user.id);
    expect(await ctx.server.accounts.deleteAccount(first.user.id)).toBe("held");
    await ctx.prisma.legalHold.update({ where: { id: opponent.id }, data: { releasedAt: new Date() } });

    // A non-owner seated in a held room that has no game yet.
    const guest = await createUser(ctx, "guest");
    const host = await createUser(ctx, "host");
    const sockets = await Promise.all([connectSocket(ctx, host.cookie), connectSocket(ctx, guest.cookie)]);
    const room = await emitOk<{ code: string; id: string }>(sockets[0], "room:create", {
      name: "Tutulan",
      gameId: "pisti",
      visibility: "PRIVATE",
      capacity: 2,
      gameConfig: {},
    });
    await emitOk(sockets[1], "room:join", { code: room.code });
    await hold("ROOM", room.id);
    const before = await dumpDatabase(ctx.prisma);
    expect(await ctx.server.accounts.deleteAccount(guest.id)).toBe("held");
    expect(await dumpDatabase(ctx.prisma)).toEqual(before);
    for (const socket of sockets) socket.close();
  });

  test("a failing notification after commit still reports the account as deleted", async () => {
    const t = await table("pisti", 2);
    const lobby = ctx.server.accounts as unknown as { deps: { lobby: { announceDeparture: () => Promise<void> } } };
    const original = lobby.deps.lobby.announceDeparture;
    lobby.deps.lobby.announceDeparture = () => Promise.reject(new Error("boom"));
    try {
      expect(await ctx.server.accounts.deleteAccount(player(t, 0).user.id)).toBe("deleted");
    } finally {
      lobby.deps.lobby.announceDeparture = original;
    }
  });

  test("a game load that overlaps the abort does not stay cached", async () => {
    const t = await table("pisti", 2);
    const games = ctx.server.games as unknown as {
      runtimes: Map<string, unknown>;
      load(id: string): Promise<unknown>;
    };
    games.runtimes.delete(t.gameSessionId);
    const events = ctx.prisma.gameEvent;
    const findMany = events.findMany;
    const gate = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    events.findMany = (async (...args: Parameters<typeof findMany>) => {
      reached.resolve();
      await gate.promise;
      return findMany(...args);
    }) as unknown as typeof findMany;
    try {
      const loading = games.load(t.gameSessionId);
      await reached.promise;
      await ctx.server.accounts.deleteAccount(player(t, 0).user.id);
      gate.resolve();
      await loading;
      await Bun.sleep(0);
      expect(games.runtimes.has(t.gameSessionId)).toBe(false);
    } finally {
      events.findMany = findMany;
    }
  });

  test("a changed ledger key is refused before it can mix or mislabel entries", async () => {
    const [first, second] = [await createUser(ctx, "keyone"), await createUser(ctx, "keytwo")];
    await ctx.server.accounts.deleteAccount(first.id);
    const other = "another-ledger-key-0123456789abcdefghij";
    const deps = (ctx.server.accounts as unknown as { deps: ConstructorParameters<typeof AccountLifecycle>[0] }).deps;
    const changed = new AccountLifecycle({ ...deps, ledgerKey: other });
    await expect(changed.deleteAccount(second.id)).rejects.toThrow(/DELETION_LEDGER_KEY/);
    await expect(exportLedger(ctx.prisma, other)).rejects.toThrow(/DELETION_LEDGER_KEY/);
    expect(await ctx.prisma.user.count()).toBe(1);
    expect(await ctx.prisma.accountDeletion.count()).toBe(1);
  });

  test("erasure refuses to run without a ledger key", async () => {
    const user = await createUser(ctx, "keyless");
    const accounts = new AccountLifecycle({ ledgerKey: "" } as ConstructorParameters<typeof AccountLifecycle>[0]);
    expect(() => accounts.deleteAccount(user.id)).toThrow(/DELETION_LEDGER_KEY/);
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  test("no HTTP route exposes erasure or export", async () => {
    const user = await createUser(ctx, "curious");
    for (const [method, path] of [
      ["DELETE", "/api/me"],
      ["DELETE", "/api/account"],
      ["POST", "/api/account/delete"],
      ["GET", "/api/me/export"],
      ["GET", "/api/account/export"],
    ] as const) {
      expect((await http(ctx, method, path, { cookie: user.cookie })).status).toBe(404);
    }
  });

  test("replaying the ledger removes accounts that a restore brought back, and only those", async () => {
    const gone = await createUser(ctx, "restored");
    const kept = await createUser(ctx, "kept");
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: gone.id } });
    await ctx.server.accounts.deleteAccount(gone.id);
    const file = LedgerFileSchema.parse(JSON.parse(JSON.stringify(await exportLedger(ctx.prisma, KEY))));
    expect(JSON.stringify(file)).not.toContain(gone.id);

    // What restoring an older backup does: the account returns and the ledger is older than the deletion.
    await ctx.prisma.user.create({ data: row });
    await ctx.prisma.accountDeletion.deleteMany();

    for (const wrong of ["", "another-ledger-key-0123456789abcdefghij"]) {
      await expect(replayLedger(ctx.prisma, ctx.server.accounts, wrong, file)).rejects.toThrow(/DELETION_LEDGER_KEY/);
    }
    expect(await ctx.prisma.accountDeletion.count()).toBe(0);
    expect(await ctx.prisma.user.count()).toBe(2);
    expect(await replayLedger(ctx.prisma, ctx.server.accounts, KEY, file)).toEqual({ listed: 1, deleted: 1, held: 0 });
    expect((await ctx.prisma.user.findMany()).map((u) => u.id)).toEqual([kept.id]);
    expect(await ctx.prisma.accountDeletion.count()).toBe(1);
    expect(await replayLedger(ctx.prisma, ctx.server.accounts, KEY, file)).toEqual({ listed: 1, deleted: 0, held: 0 });
  });
});

/** Play until the player on turn has one unconfirmed step. */
async function draftOneStep(t: GameTable<TavlaView>): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const view = player(t, 0).latest?.view as TavlaView;
    if (view.phase === "opening") {
      const [a, b] = view.openingRolls;
      await t.actOk(a !== null && b === null ? 1 : 0, { type: "roll" });
      continue;
    }
    if (view.phase === "roll") {
      await t.actOk(view.turn, { type: "roll" });
      continue;
    }
    const step = player(t, view.turn).latest?.view.legalSteps[0];
    if (!step) throw new Error("no legal step");
    await t.actOk(view.turn, { type: "move", ...step });
    return;
  }
  throw new Error("never reached a move");
}
