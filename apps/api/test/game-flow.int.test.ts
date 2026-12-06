import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SeededRng } from "@magdurlar/game-engine";
import type { FixturePlayerView } from "@magdurlar/game-fixture";
import type { RoomSnapshot } from "@magdurlar/shared";
import { assertPrivateDelivery, type GameTable, startGame, until } from "./helpers/game-flow.ts";
import { emitOk, errorCode, resetState, startTestServer, type TestContext } from "./helpers/server.ts";

/** Exercises the shared Phase 2 game-flow helpers against the fixture game. */
let ctx: TestContext;
const tables: GameTable<FixturePlayerView>[] = [];

beforeAll(async () => {
  ctx = await startTestServer({}, { rng: new SeededRng(77), socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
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

describe("game-flow helpers", () => {
  test("start, act, reject and complete with private, ordered delivery", async () => {
    const table = await startGame<FixturePlayerView>(ctx, "fixture", 3, {
      gameConfig: { bidding: false, handSize: 2 },
    });
    tables.push(table);
    expect(table.seats.map((s) => s.seat)).toEqual([0, 1, 2]);

    const turn = () => table.seats[0]?.latest?.view.turn as number;
    const other = (turn() + 1) % 3;
    const before = table.version();
    const outOfTurn = await table.act(other, { type: "play", card: table.seats[other]?.latest?.view.hand[0] });
    expect(errorCode(outOfTurn)).toBe("NOT_YOUR_TURN");
    const stale = await table.act(
      turn(),
      { type: "play", card: table.seats[turn()]?.latest?.view.hand[0] },
      { expectedVersion: before + 5 },
    );
    expect(errorCode(stale)).toBe("STALE_VERSION");
    const malformed = await table.act(turn(), { type: "play", card: "x" });
    expect(errorCode(malformed)).toBe("VALIDATION_ERROR");
    expect(table.version()).toBe(before);

    while (table.seats[0]?.latest?.status === "ACTIVE") {
      const seat = turn();
      await table.actOk(seat, { type: "play", card: table.seats[seat]?.latest?.view.hand[0] });
    }
    expect(table.seats.every((s) => s.latest?.status === "COMPLETED" && s.latest.outcome !== null)).toBe(true);
    assertPrivateDelivery(table);

    const synced = await table.sync(1);
    expect(synced?.seat).toBe(1);
    expect(synced?.version).toBe(table.version());
    const owner = table.seats[0];
    if (!owner) throw new Error("missing seat 0");
    const room = await emitOk<RoomSnapshot | null>(owner.socket, "room:sync", {});
    expect(room?.status).toBe("WAITING");
  });

  test("assertPrivateDelivery detects a projection addressed to another seat", async () => {
    const table = await startGame<FixturePlayerView>(ctx, "fixture", 2, { gameConfig: { bidding: false } });
    tables.push(table);
    const [a, b] = table.seats;
    if (!a?.latest || !b?.latest) throw new Error("missing projections");
    a.pushes.push({ ...b.latest, version: a.latest.version + 1 });
    expect(() => assertPrivateDelivery(table)).toThrow(/addressed to seat 1/);
  });

  test("after completion the final projection stays readable, actions are refused, and a rematch takes over", async () => {
    const table = await startGame<FixturePlayerView>(ctx, "fixture", 2, {
      gameConfig: { bidding: false, handSize: 1 },
    });
    tables.push(table);
    const turn = () => table.seats[0]?.latest?.view.turn as number;
    while (table.seats[0]?.latest?.status === "ACTIVE") {
      const seat = turn();
      await table.actOk(seat, { type: "play", card: table.seats[seat]?.latest?.view.hand[0] });
    }
    const final = table.version();
    const [first, second] = table.seats;
    if (!first || !second) throw new Error("missing seats");

    // The finished game is still what game:sync returns (the client keeps its board on screen).
    const synced = await table.sync(0);
    expect(synced).toMatchObject({ gameSessionId: table.gameSessionId, status: "COMPLETED", version: final, seat: 0 });
    expect(synced?.outcome?.winnerSeats.length).toBeGreaterThan(0);

    // Any action on the finished game is refused and changes nothing.
    const late = await table.act(0, { type: "play", card: 0 });
    expect(errorCode(late)).toBe("INVALID_STATE");
    expect((await table.sync(1))?.version).toBe(final);

    // Rematch: a new session starts; the old session id is refused and sync moves to the new game.
    for (const s of table.seats) await emitOk(s.socket, "room:setReady", { ready: true });
    const { gameSessionId: rematchId } = await emitOk<{ gameSessionId: string }>(first.socket, "room:start", {});
    expect(rematchId).not.toBe(table.gameSessionId);
    await until(() => table.seats.every((s) => s.latest?.gameSessionId === rematchId));
    const stale = await table.act(
      0,
      { type: "play", card: 0 },
      { gameSessionId: table.gameSessionId, expectedVersion: final },
    );
    expect(errorCode(stale)).toBe("STALE_VERSION");
    expect((await table.sync(1))?.gameSessionId).toBe(rematchId);
    // No push for the old session arrived after the rematch started.
    const firstRematchPush = second.pushes.findIndex((m) => m.gameSessionId === rematchId);
    expect(second.pushes.slice(firstRematchPush).every((m) => m.gameSessionId === rematchId)).toBe(true);
  });
});
