import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SeededRng } from "@magdurlar/game-engine";
import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import { type DamaPlayerView, parseDamaSquare } from "@magdurlar/shared/games/dama";
import { assertPrivateDelivery, type GameTable, startGame } from "../helpers/game-flow.ts";
import {
  type ClientSocket,
  connectSocket,
  emitOk,
  errorCode,
  resetState,
  startTestServer,
  type TestContext,
} from "../helpers/server.ts";

/** API integration tests for Türk Daması (track D). */
let ctx: TestContext;
const tables: GameTable<DamaPlayerView>[] = [];
const extraSockets: ClientSocket[] = [];

beforeAll(async () => {
  ctx = await startTestServer({}, { rng: new SeededRng(4), socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
});
afterAll(async () => {
  await ctx.stop();
});
beforeEach(async () => {
  await resetState(ctx);
});
afterEach(() => {
  for (const t of tables.splice(0)) t.close();
  for (const s of extraSockets.splice(0)) s.close();
});

function sq(name: string): number {
  const square = parseDamaSquare(name);
  if (square === null) throw new Error(`bad square ${name}`);
  return square;
}

async function start(): Promise<GameTable<DamaPlayerView>> {
  const table = await startGame<DamaPlayerView>(ctx, "dama", 2);
  tables.push(table);
  return table;
}

function view(table: GameTable<DamaPlayerView>, seat = 0): DamaPlayerView {
  const v = table.seats[seat]?.latest?.view;
  if (!v) throw new Error("no view");
  return v;
}

/** Deterministic directed strategy: the first legal move (the server lists captures first when forced). */
async function playFirstMove(table: GameTable<DamaPlayerView>): Promise<number> {
  const v = view(table);
  const move = v.legalMoves[0];
  if (!move) throw new Error("no legal move");
  return table.actOk(v.turn, { type: "move", path: move.path });
}

async function roomOf(table: GameTable<DamaPlayerView>): Promise<RoomSnapshot | null> {
  const owner = table.seats[0];
  if (!owner) throw new Error("no seat 0");
  return emitOk<RoomSnapshot | null>(owner.socket, "room:sync", {});
}

describe("dama over the API", () => {
  test("private delivery, scripted legal moves and rejected actions", async () => {
    const table = await start();
    const white = view(table).white;
    const black = 1 - white;
    for (const seat of [0, 1]) {
      const v = view(table, seat);
      expect(v.seat).toBe(seat);
      expect(v.white).toBe(white);
      expect(v.turn).toBe(white);
      expect(v.board.filter((p) => p?.color === "white")).toHaveLength(16);
      expect(v.legalMoves).toHaveLength(8);
      // Raw state fields never leave the API.
      expect(Object.keys(v).sort()).toEqual(
        ["board", "drawOffer", "lastMove", "legalMoves", "quietPlies", "result", "seat", "turn", "white"].sort(),
      );
    }

    const before = table.version();
    const legal = { type: "move", path: [sq("a3"), sq("a4")] };
    expect(errorCode(await table.act(black, { type: "move", path: [sq("a6"), sq("a5")] }))).toBe("NOT_YOUR_TURN");
    expect(errorCode(await table.act(white, { type: "move", path: [sq("a3"), sq("b4")] }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(white, { type: "move", path: [sq("a6"), sq("a5")] }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(white, { type: "move", path: "a3-a4" }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(white, { type: "move", path: [sq("a3"), 99] }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(white, { ...legal, seat: black }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(white, { type: "respondDraw", accept: true }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(white, legal, { gameSessionId: crypto.randomUUID() }))).toBe("STALE_VERSION");
    expect(errorCode(await table.act(white, legal, { expectedVersion: before + 3 }))).toBe("STALE_VERSION");
    const rejected = await table.act(white, { type: "move", path: [sq("a3"), sq("b4")] });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.message).toBe("Bu hamle kurallara uygun değil.");
    expect(table.version()).toBe(before);

    // A scripted legal sequence of quiet opening moves; versions increase by one per accepted action.
    const v1 = await table.actOk(white, legal);
    expect(v1).toBe(before + 1);
    expect(view(table).lastMove).toEqual({ path: [sq("a3"), sq("a4")], captured: [] });
    const v2 = await table.actOk(black, { type: "move", path: [sq("h6"), sq("h5")] });
    expect(v2).toBe(v1 + 1);
    const v3 = await table.actOk(white, { type: "move", path: [sq("b3"), sq("b4")] });
    expect(v3).toBe(v2 + 1);
    expect(view(table, 0)).toEqual({ ...view(table, 1), seat: 0 });
    assertPrivateDelivery(table);
  });

  test("a directed game reaches completion and the room returns to WAITING", async () => {
    const table = await start();
    let actions = 0;
    while (table.seats[0]?.latest?.status === "ACTIVE") {
      if (++actions > 400) throw new Error("directed game did not finish");
      await playFirstMove(table);
    }
    for (const seat of table.seats) {
      expect(seat.latest?.status).toBe("COMPLETED");
      expect(seat.latest?.outcome).not.toBeNull();
      expect(seat.latest?.view.result).not.toBeNull();
      expect(seat.latest?.view.legalMoves).toEqual([]);
    }
    const outcome = table.seats[0]?.latest?.outcome;
    const result = view(table).result;
    if (result?.winner === null) expect(outcome?.winnerSeats).toEqual([]);
    else expect(outcome?.winnerSeats).toEqual([result?.winner as number]);
    assertPrivateDelivery(table);
    const room = await roomOf(table);
    expect(room?.status).toBe("WAITING");
  });

  test("resignation off-turn ends the game", async () => {
    const table = await start();
    const black = 1 - view(table).white;
    await table.actOk(black, { type: "resign" });
    expect(table.seats[0]?.latest?.status).toBe("COMPLETED");
    expect(table.seats[0]?.latest?.outcome?.winnerSeats).toEqual([view(table).white]);
    expect(view(table).result).toEqual({ winner: view(table).white, reason: "resign" });
    expect(errorCode(await table.act(black, { type: "resign" }))).not.toBeNull();
    expect((await roomOf(table))?.status).toBe("WAITING");
    assertPrivateDelivery(table);
  });

  test("draw offer, decline by moving, then agreement", async () => {
    const table = await start();
    const white = view(table).white;
    const black = 1 - white;
    await table.actOk(black, { type: "offerDraw" });
    expect(view(table).drawOffer).toBe(black);
    expect(errorCode(await table.act(black, { type: "offerDraw" }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(black, { type: "respondDraw", accept: true }))).toBe("ILLEGAL_ACTION");
    // The offerer's opponent moving declines the offer.
    await table.actOk(white, { type: "move", path: [sq("c3"), sq("c4")] });
    expect(view(table).drawOffer).toBeNull();
    await table.actOk(white, { type: "offerDraw" });
    await table.actOk(black, { type: "respondDraw", accept: true });
    expect(table.seats[1]?.latest?.status).toBe("COMPLETED");
    expect(table.seats[1]?.latest?.outcome).toMatchObject({ winnerSeats: [], scores: { 0: 0.5, 1: 0.5 } });
    assertPrivateDelivery(table);
  });

  test("after a server restart, game:sync returns the same projection and play continues", async () => {
    const table = await start();
    await playFirstMove(table);
    await playFirstMove(table);
    const before = table.seats.map((s) => s.latest as GameStateMessage<DamaPlayerView>);

    const restarted = await startTestServer({}, { socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
    try {
      const sockets = await Promise.all(table.seats.map((s) => connectSocket(restarted, s.user.cookie)));
      extraSockets.push(...sockets);
      const synced: GameStateMessage<DamaPlayerView>[] = [];
      for (const [seat, socket] of sockets.entries()) {
        const snapshot = await emitOk<GameStateMessage<DamaPlayerView>>(socket, "game:sync", {});
        expect(snapshot.seat).toBe(seat);
        expect(snapshot.version).toBe(before[seat]?.version as number);
        expect(snapshot.view).toEqual(before[seat]?.view as DamaPlayerView);
        synced.push(snapshot);
      }
      const current = synced[0] as GameStateMessage<DamaPlayerView>;
      const mover = current.view.turn;
      const move = current.view.legalMoves[0];
      if (!move) throw new Error("no legal move after restart");
      const res = await emitOk<{ version: number }>(sockets[mover] as ClientSocket, "game:action", {
        gameSessionId: current.gameSessionId,
        actionId: crypto.randomUUID(),
        expectedVersion: current.version,
        action: { type: "move", path: move.path },
      });
      expect(res.version).toBe(current.version + 1);
      const after = await emitOk<GameStateMessage<DamaPlayerView>>(sockets[1 - mover] as ClientSocket, "game:sync", {});
      expect(after.version).toBe(res.version);
      expect(after.view.lastMove?.path).toEqual(move.path);
      expect(after.view.turn).toBe(1 - mover);
    } finally {
      await restarted.stop();
    }
  });
});
