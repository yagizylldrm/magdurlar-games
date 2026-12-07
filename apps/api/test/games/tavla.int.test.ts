import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { Prisma } from "@magdurlar/database";
import { type Rng, SeededRng } from "@magdurlar/game-engine";
import { initialPoints, type TavlaState, tavlaGame } from "@magdurlar/game-tavla";
import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import type { TavlaAction, TavlaView } from "@magdurlar/shared/games/tavla";
import { confirmPendingTavlaTurns } from "../../src/games/tavla-confirm-pending.ts";
import { assertPrivateDelivery, type GameTable, startGame, until } from "../helpers/game-flow.ts";
import { connectSocket, emitOk, errorCode, resetState, startTestServer, type TestContext } from "../helpers/server.ts";

/** Tavla over the real API: projections, validation, completion and restart. */
let ctx: TestContext;
const tables: GameTable<TavlaView>[] = [];

beforeAll(async () => {
  ctx = await startTestServer({}, { rng: new SeededRng(31), socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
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

async function start(gameConfig: Record<string, unknown> = {}): Promise<GameTable<TavlaView>> {
  const table = await startGame<TavlaView>(ctx, "tavla", 2, { gameConfig });
  tables.push(table);
  return table;
}

function view(table: GameTable<TavlaView>, seat = 0): TavlaView {
  const v = table.seats[seat]?.latest?.view;
  if (!v) throw new Error(`no view for seat ${seat}`);
  return v;
}

/**
 * The seat that must act next and a legal action for it, chosen from the projection only (a directed
 * strategy: bear off when possible, otherwise the first legal step). Null when the match is over.
 */
function nextAction(table: GameTable<TavlaView>): { seat: number; action: TavlaAction } | null {
  const v = view(table);
  switch (v.phase) {
    case "matchOver":
      return null;
    case "gameOver":
      return { seat: 0, action: { type: "roll" } };
    case "opening": {
      const [a, b] = v.openingRolls;
      return { seat: a !== null && b === null ? 1 : 0, action: { type: "roll" } };
    }
    case "roll":
      return { seat: v.turn, action: { type: "roll" } };
    case "move": {
      if (v.draft?.canConfirm) return { seat: v.turn, action: { type: "confirm" } };
      const steps = view(table, v.turn).legalSteps;
      const step = steps.find((s) => s.to === "off") ?? steps[0];
      if (!step) throw new Error("move phase without legal steps");
      return { seat: v.turn, action: { type: "move", ...step } };
    }
  }
}

/** Every version each seat received carries the same public board (perfect information). */
function assertSamePublicViews(table: GameTable<TavlaView>): void {
  const strip = (m: GameStateMessage<TavlaView>) => JSON.stringify({ ...m.view, seat: null, legalSteps: [] });
  const [a, b] = table.seats;
  if (!a || !b) throw new Error("missing seats");
  const byVersion = new Map(b.pushes.map((m) => [m.version, m]));
  for (const m of a.pushes) {
    const other = byVersion.get(m.version);
    if (!other) continue;
    expect(strip(m)).toBe(strip(other));
    // Legal-step hints go only to the seat that is moving.
    if (m.view.phase === "move") {
      const open = !m.view.draft?.canConfirm;
      expect(m.view.legalSteps.length > 0).toBe(open && m.view.turn === 0);
      expect(other.view.legalSteps.length > 0).toBe(open && other.view.turn === 1);
    } else {
      expect(m.view.legalSteps).toEqual([]);
      expect(other.view.legalSteps).toEqual([]);
    }
  }
}

describe("tavla over the API", () => {
  test("rejections leave the version unchanged; a 1-point match completes with private delivery", async () => {
    const table = await start({ matchPoints: 1 });
    expect(view(table).phase).toBe("opening");
    expect(view(table).matchPoints).toBe(1);
    expect(view(table, 0).seat).toBe(0);
    expect(view(table, 1).seat).toBe(1);

    // Opening: seat 0 rolls; rolling twice before the opponent is refused.
    await table.actOk(0, { type: "roll" });
    let before = table.version();
    expect(errorCode(await table.act(0, { type: "roll" }))).toBe("NOT_YOUR_TURN");
    expect(errorCode(await table.act(1, { type: "move", from: 1, to: 3, die: 2 }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(1, { type: "roll", seat: 0 }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(1, { type: "move", from: 0, to: 3, die: 3 }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(1, { type: "double" }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(1, { type: "roll" }, { gameSessionId: crypto.randomUUID() }))).toBe(
      "STALE_VERSION",
    );
    expect(errorCode(await table.act(1, { type: "roll" }, { expectedVersion: before + 3 }))).toBe("STALE_VERSION");
    expect(table.version()).toBe(before);

    // Finish the opening (ties re-roll) until someone has to roll both dice.
    while (view(table).phase === "opening") {
      const next = nextAction(table);
      if (!next) throw new Error("unexpected end");
      await table.actOk(next.seat, next.action);
    }
    expect(view(table).phase).toBe("roll");
    const starter = view(table).turn;
    const [o0, o1] = view(table).openingRolls;
    expect(o0).not.toBe(o1);
    expect(starter).toBe((o0 ?? 0) > (o1 ?? 0) ? 0 : 1);
    before = table.version();
    expect(errorCode(await table.act(1 - starter, { type: "roll" }))).toBe("NOT_YOUR_TURN");
    expect(errorCode(await table.act(starter, { type: "move", from: 13, to: 10, die: 3 }))).toBe("ILLEGAL_ACTION");
    expect(table.version()).toBe(before);

    await table.actOk(starter, { type: "roll" });
    if (view(table).phase === "move") {
      before = table.version();
      const unrolled = [1, 2, 3, 4, 5, 6].find((d) => !view(table).dice.includes(d)) as number;
      expect(errorCode(await table.act(starter, { type: "move", from: 13, to: 13 - unrolled, die: unrolled }))).toBe(
        "ILLEGAL_ACTION",
      );
      const legal = view(table, starter).legalSteps[0];
      if (!legal) throw new Error("no legal step");
      expect(errorCode(await table.act(1 - starter, { type: "move", ...legal }))).toBe("NOT_YOUR_TURN");
      expect(table.version()).toBe(before);
    }

    // Play to completion with a directed legal strategy (bear off first).
    for (let i = 0; i < 4_000; i++) {
      const next = nextAction(table);
      if (!next) break;
      await table.actOk(next.seat, next.action);
    }
    for (const s of table.seats) {
      expect(s.latest?.status).toBe("COMPLETED");
      expect(s.latest?.outcome).not.toBeNull();
    }
    const final = view(table);
    const winner = table.seats[0]?.latest?.outcome?.winnerSeats[0] as number;
    expect(final.phase).toBe("matchOver");
    expect(final.off[winner]).toBe(15);
    expect(final.score[winner]).toBe(final.lastGame?.points as number);
    expect(table.seats[0]?.latest?.outcome?.scores[winner]).toBeGreaterThanOrEqual(1);

    assertPrivateDelivery(table);
    assertSamePublicViews(table);
    const owner = table.seats[0];
    if (!owner) throw new Error("missing seat 0");
    const room = await emitOk<RoomSnapshot | null>(owner.socket, "room:sync", {});
    expect(room?.status).toBe("WAITING");
  });

  test("resigning out of turn concedes the match", async () => {
    const table = await start();
    await table.actOk(0, { type: "roll" });
    await table.actOk(1, { type: "resign" });
    for (const s of table.seats) {
      expect(s.latest?.status).toBe("COMPLETED");
      expect(s.latest?.outcome?.winnerSeats).toEqual([0]);
    }
    assertPrivateDelivery(table);
  });

  test("a restarted server rehydrates mid-game; sync returns the same projection and play continues", async () => {
    const table = await start({ matchPoints: 3 });
    for (let i = 0; i < 12; i++) {
      const next = nextAction(table);
      if (!next) throw new Error("ended early");
      await table.actOk(next.seat, next.action);
    }
    const before = table.seats.map((s) => s.latest as GameStateMessage<TavlaView>);
    table.close();

    const restarted = await startTestServer();
    const sockets: Awaited<ReturnType<typeof connectSocket>>[] = [];
    try {
      const latest: GameStateMessage<TavlaView>[] = [];
      for (const [i, s] of table.seats.entries()) {
        const socket = await connectSocket(restarted, s.user.cookie);
        sockets.push(socket);
        const snapshot = await emitOk<GameStateMessage<TavlaView>>(socket, "game:sync", {});
        expect(snapshot.seat).toBe(i);
        expect(snapshot.version).toBe(before[i]?.version as number);
        expect(snapshot.view).toEqual(before[i]?.view as TavlaView);
        latest.push(snapshot);
        socket.on("game:state", (m) => {
          latest[i] = m as GameStateMessage<TavlaView>;
        });
      }
      // Continue with whatever the rehydrated projection asks for.
      const v = latest[0]?.view as TavlaView;
      const seat = v.phase === "opening" ? (v.openingRolls[0] !== null && v.openingRolls[1] === null ? 1 : 0) : v.turn;
      const step = latest[seat]?.view.legalSteps[0];
      const action: TavlaAction =
        v.phase !== "move" ? { type: "roll" } : step ? { type: "move", ...step } : { type: "confirm" };
      const res = await emitOk<{ version: number }>(sockets[seat] as (typeof sockets)[number], "game:action", {
        gameSessionId: latest[seat]?.gameSessionId,
        actionId: crypto.randomUUID(),
        expectedVersion: latest[seat]?.version,
        action,
      });
      expect(res.version).toBe((before[0]?.version as number) + 1);
      await until(() => latest.every((m) => m.version === res.version));
    } finally {
      for (const s of sockets) s.close();
      await restarted.stop();
    }
  });

  test("an opening tie stays visible and either player re-rolls", async () => {
    // Scripted dice: 3 and 3 (tie), then 4 and 1; afterwards seeded.
    const queue = [2, 2, 3, 0];
    const fallback = new SeededRng(5);
    const rng: Rng = {
      kind: "seeded",
      int: (max) => queue.shift() ?? fallback.int(max),
      shuffle: (items) => fallback.shuffle(items),
    };
    const own = await startTestServer({}, { rng, socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
    try {
      await resetState(own);
      const table = await startGame<TavlaView>(own, "tavla", 2);
      tables.push(table);
      await table.actOk(0, { type: "roll" });
      await table.actOk(1, { type: "roll" });
      expect(view(table).phase).toBe("opening");
      expect(view(table).openingRolls).toEqual([3, 3]);
      await table.actOk(1, { type: "roll" });
      expect(view(table).openingRolls).toEqual([null, 4]);
      expect(errorCode(await table.act(1, { type: "roll" }))).toBe("NOT_YOUR_TURN");
      await table.actOk(0, { type: "roll" });
      expect(view(table).phase).toBe("roll");
      expect(view(table).turn).toBe(1);
      assertPrivateDelivery(table);
    } finally {
      for (const t of tables.splice(0)) t.close();
      await own.stop();
    }
  });
});

/** Overwrites the stored game state; bumping the version makes the API reload it. */
async function craft(table: GameTable<TavlaView>, patch: (state: TavlaState) => TavlaState): Promise<number> {
  const row = await ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: table.gameSessionId } });
  const state = patch(structuredClone(row.state) as unknown as TavlaState);
  const version = row.version + 1;
  await ctx.prisma.gameSession.update({
    where: { id: row.id },
    data: { state: state as unknown as Prisma.InputJsonValue, version },
  });
  for (const s of table.seats) s.latest = await table.sync(s.seat);
  return version;
}

/** Seat 0 to move from the opening position with a 3 and a 1. */
const mover = (state: TavlaState): TavlaState => ({
  ...state,
  phase: "move",
  turn: 0,
  dice: [3, 1],
  openingRolls: [3, 1],
  lastRoll: { seat: 0, dice: [3, 1], blocked: false },
  draft: undefined,
});

/** Seat 0 has one checker left on point 1. */
const lastChecker = (state: TavlaState): TavlaState => {
  const points = initialPoints().map(() => ({ owner: null as number | null, count: 0 }));
  points[0] = { owner: 0, count: 1 };
  points[19] = { owner: 1, count: 15 };
  return { ...mover(state), points, bar: [0, 0], off: [14, 0] };
};

const first = { type: "move", from: 13, to: 10, die: 3 } as const;
const second = { type: "move", from: 8, to: 7, die: 1 } as const;
const board = (v: TavlaView) => ({ points: v.points, bar: v.bar, off: v.off, dice: v.dice });

describe("tavla transactional turns over the API", () => {
  test("undo, reset and confirm are versioned actions seen alike by both players", async () => {
    const table = await start();
    let version = await craft(table, mover);
    const startBoard = board(view(table));
    for (const action of [first, { type: "undo" }, first, second, { type: "reset" }, first, second]) {
      expect(await table.actOk(0, action)).toBe(++version);
    }
    expect(view(table, 1).draft).toEqual(view(table, 0).draft as never);
    expect(view(table, 1).turn).toBe(0);
    expect(view(table, 1).draft?.canConfirm).toBe(true);
    expect(view(table, 1).legalSteps).toEqual([]);
    expect(errorCode(await table.act(1, { type: "roll" }))).toBe("NOT_YOUR_TURN");
    await table.actOk(0, { type: "reset" });
    expect(board(view(table, 1))).toEqual(startBoard);
    await table.actOk(0, first);
    await table.actOk(0, second);
    await table.actOk(0, { type: "confirm" });
    for (const seat of [0, 1]) expect(view(table, seat)).toMatchObject({ phase: "roll", turn: 1, draft: null });
    assertPrivateDelivery(table);
    assertSamePublicViews(table);
  });

  test("invalid, duplicate and stale turn actions change nothing", async () => {
    const table = await start();
    await craft(table, mover);
    await table.actOk(0, first);
    let before = table.version();
    expect(errorCode(await table.act(0, { type: "confirm" }))).toBe("ILLEGAL_ACTION");
    for (const type of ["undo", "reset", "confirm"]) {
      expect(errorCode(await table.act(1, { type }))).toBe("NOT_YOUR_TURN");
    }
    expect(errorCode(await table.act(0, { type: "undo", board: [] }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(0, { type: "undo" }, { expectedVersion: before - 1 }))).toBe("STALE_VERSION");
    expect(table.version()).toBe(before);

    await table.actOk(0, second);
    const actionId = crypto.randomUUID();
    const sent = table.version();
    expect((await table.act(0, { type: "undo" }, { actionId })).ok).toBe(true);
    await table.waitForVersion(sent + 1);
    expect(errorCode(await table.act(0, { type: "undo" }, { actionId }))).toBe("DUPLICATE_ACTION");
    expect((await table.sync(0))?.version).toBe(sent + 1);

    await table.actOk(0, second);
    await table.actOk(0, { type: "confirm" });
    before = table.version();
    expect(errorCode(await table.act(0, { type: "undo" }))).toBe("NOT_YOUR_TURN");
    expect(errorCode(await table.act(1, { type: "undo" }))).toBe("ILLEGAL_ACTION");
    expect(table.version()).toBe(before);
  });

  test("the final checker completes the match only on confirm", async () => {
    const table = await start({ matchPoints: 1 });
    await craft(table, lastChecker);
    await table.actOk(0, { type: "move", from: 1, to: "off", die: 3 });
    expect(table.seats[1]?.latest).toMatchObject({ status: "ACTIVE", outcome: null });
    const room = () => ctx.prisma.room.findUniqueOrThrow({ where: { id: table.room.id } });
    expect((await room()).status).toBe("IN_GAME");
    await table.actOk(0, { type: "confirm" });
    for (const s of table.seats) {
      expect(s.latest).toMatchObject({ status: "COMPLETED", outcome: { winnerSeats: [0], reason: "match" } });
    }
    expect((await room()).status).toBe("WAITING");
  });

  test("refresh, a second tab and a restart keep the unconfirmed turn", async () => {
    const table = await start();
    await craft(table, mover);
    const startBoard = board(view(table));
    const tab = await connectSocket(ctx, table.seats[0]?.user.cookie as string);
    const tabPushes: GameStateMessage<TavlaView>[] = [];
    tab.on("game:state", (m) => tabPushes.push(m as GameStateMessage<TavlaView>));
    await table.actOk(0, first);
    await until(() => tabPushes.some((m) => m.version === table.version()));
    expect(tabPushes.at(-1)?.view).toEqual(view(table, 0));
    tab.close();
    const before = table.seats[0]?.latest as GameStateMessage<TavlaView>;
    table.close();

    const restarted = await startTestServer();
    const socket = await connectSocket(restarted, table.seats[0]?.user.cookie as string);
    try {
      const synced = await emitOk<GameStateMessage<TavlaView>>(socket, "game:sync", {});
      expect(synced.view).toEqual(before.view);
      await emitOk(socket, "game:action", {
        gameSessionId: synced.gameSessionId,
        actionId: crypto.randomUUID(),
        expectedVersion: synced.version,
        action: { type: "undo" },
      });
      const after = await emitOk<GameStateMessage<TavlaView>>(socket, "game:sync", {});
      expect(after.version).toBe(synced.version + 1);
      expect(board(after.view)).toEqual(startBoard);
    } finally {
      socket.close();
      await restarted.stop();
    }
  });

  test("a game saved mid-turn before drafts existed can be continued and undone", async () => {
    const table = await start();
    await craft(table, (state) => {
      const legacy = { ...mover(state), dice: [1] };
      delete legacy.draft;
      return legacy;
    });
    const startBoard = board(view(table));
    expect(view(table).draft).toEqual({ moves: [], playable: 1, canConfirm: false });
    expect(errorCode(await table.act(0, { type: "undo" }))).toBe("ILLEGAL_ACTION");
    await table.actOk(0, second);
    await table.actOk(0, { type: "undo" });
    expect(board(view(table))).toEqual(startBoard);
  });

  test("rollback script confirms only completed turns", async () => {
    const complete = await start();
    await craft(complete, mover);
    await complete.actOk(0, first);
    await complete.actOk(0, second);
    const open = await start();
    await craft(open, mover);
    await open.actOk(0, first);
    const finishing = await start({ matchPoints: 1 });
    await craft(finishing, lastChecker);
    await finishing.actOk(0, { type: "move", from: 1, to: "off", die: 3 });

    const row = (t: GameTable<TavlaView>) =>
      ctx.prisma.gameSession.findUniqueOrThrow({ where: { id: t.gameSessionId } });
    const versions = [(await row(complete)).version, (await row(open)).version, (await row(finishing)).version];
    const confirmed = await confirmPendingTavlaTurns(ctx.prisma, tavlaGame);
    expect(confirmed.sort()).toEqual([complete.gameSessionId, finishing.gameSessionId].sort());

    expect(await row(complete)).toMatchObject({ version: (versions[0] as number) + 1, status: "ACTIVE" });
    expect((await row(complete)).state).toMatchObject({ phase: "roll", turn: 1 });
    // The unfinished turn keeps its board but loses its draft, which the older release would leave to go stale.
    expect((await row(open)).version).toBe((versions[1] as number) + 1);
    expect((await row(open)).state).toMatchObject({ phase: "move", turn: 0, dice: [1], draft: null });
    expect(await row(finishing)).toMatchObject({ version: (versions[2] as number) + 1, status: "COMPLETED" });
    const room = await ctx.prisma.room.findUniqueOrThrow({ where: { id: finishing.room.id } });
    expect(room.status).toBe("WAITING");
    expect(await confirmPendingTavlaTurns(ctx.prisma, tavlaGame)).toEqual([]);
  });
});
