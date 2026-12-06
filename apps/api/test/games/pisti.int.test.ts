import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SeededRng } from "@magdurlar/game-engine";
import { collectLeaves, findKeyPaths } from "@magdurlar/game-engine/testing";
import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import type { CardCode } from "@magdurlar/shared/games/cards";
import type { PistiPlayerView } from "@magdurlar/shared/games/pisti";
import { assertPrivateDelivery, type GameTable, startGame } from "../helpers/game-flow.ts";
import {
  connectSocket,
  emit,
  emitOk,
  errorCode,
  resetState,
  startTestServer,
  type TestContext,
} from "../helpers/server.ts";

type Msg = GameStateMessage<PistiPlayerView>;

let ctx: TestContext;
const tables: GameTable<PistiPlayerView>[] = [];

beforeAll(async () => {
  ctx = await startTestServer({}, { rng: new SeededRng(41), socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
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

const view = (table: GameTable<PistiPlayerView>, seat = 0) => table.seats[seat]?.latest?.view as PistiPlayerView;
const turnOf = (table: GameTable<PistiPlayerView>) => view(table).turn as number;
const handOf = (table: GameTable<PistiPlayerView>, seat: number) => view(table, seat).hand;

/** Directed legal strategy: capture when possible (Vale last), else play the first card. */
function chooseCard(v: PistiPlayerView): CardCode {
  const top = v.tableTop;
  if (top) {
    const match = v.hand.find((c) => c.slice(1) === top.slice(1));
    if (match) return match;
  }
  return v.hand[0] as CardCode;
}

/** For every version both seats saw, seat A's own hand never appears in seat B's push of that version. */
function assertHandsIsolatedPerVersion(table: GameTable<PistiPlayerView>): number {
  let compared = 0;
  for (const owner of table.seats) {
    const ownHands = new Map(owner.pushes.map((m) => [m.version, m.view.hand]));
    for (const other of table.seats) {
      if (other === owner) continue;
      for (const push of other.pushes) {
        const hand = ownHands.get(push.version);
        if (!hand) continue;
        const leaves = new Set(collectLeaves(push.view));
        for (const card of hand) {
          if (leaves.has(card))
            throw new Error(`v${push.version}: seat ${other.seat} saw ${card} of seat ${owner.seat}`);
        }
        for (const key of ["hands", "stock", "captured", "pile", "faceDown"]) {
          if (findKeyPaths(push.view, key).length) throw new Error(`v${push.version}: hidden key ${key}`);
        }
        compared++;
      }
    }
  }
  return compared;
}

async function playToCompletion(table: GameTable<PistiPlayerView>, cap = 2_000): Promise<number> {
  let actions = 0;
  while (table.seats[0]?.latest?.status === "ACTIVE") {
    if (++actions > cap) throw new Error("game did not complete");
    const seat = turnOf(table);
    await table.actOk(seat, { type: "play", card: chooseCard(view(table, seat)) });
  }
  return actions;
}

describe("pişti over the API", () => {
  test("2 players: private projections, rejections, a legal sequence and completion", async () => {
    const table = await startGame<PistiPlayerView>(ctx, "pisti", 2, { gameConfig: { targetScore: 51 } });
    tables.push(table);
    const first = view(table);
    expect(first.seatCount).toBe(2);
    expect(first.targetScore).toBe(51);
    expect(first.faceDownCount).toBe(3);
    expect(first.tableCount).toBe(4);
    expect(first.stockCount).toBe(40);
    expect(first.turn).toBe((first.dealer + 1) % 2);
    for (const s of table.seats) expect(s.latest?.view.hand).toHaveLength(4);

    const turn = turnOf(table);
    const other = (turn + 1) % 2;
    const before = table.version();

    const outOfTurn = await table.act(other, { type: "play", card: handOf(table, other)[0] });
    expect(errorCode(outOfTurn)).toBe("NOT_YOUR_TURN");
    const notMine = await table.act(turn, { type: "play", card: handOf(table, other)[0] });
    expect(errorCode(notMine)).toBe("ILLEGAL_ACTION");
    if (!notMine.ok) expect(notMine.error.message).toBe("Bu kart elinizde değil.");
    for (const bad of [
      { type: "play", card: "Z9" },
      { type: "play" },
      { type: "play", card: handOf(table, turn)[0], seat: turn },
      { type: "pass" },
    ]) {
      expect(errorCode(await table.act(turn, bad))).toBe("VALIDATION_ERROR");
    }
    const wrongSession = await table.act(
      turn,
      { type: "play", card: handOf(table, turn)[0] },
      { gameSessionId: crypto.randomUUID() },
    );
    expect(errorCode(wrongSession)).not.toBeNull();
    expect(table.version()).toBe(before);

    // Scripted legal sequence: four plays alternate turns and bump the version each time.
    let version = before;
    for (let i = 0; i < 4; i++) {
      const seat = turnOf(table);
      const card = handOf(table, seat)[0] as CardCode;
      const next = await table.actOk(seat, { type: "play", card });
      expect(next).toBeGreaterThan(version);
      version = next;
      expect(handOf(table, seat)).not.toContain(card);
      expect(turnOf(table)).toBe((seat + 1) % 2);
    }
    // Stale: an action built on an older version is refused and changes nothing.
    const staleSeat = turnOf(table);
    const stale = await table.act(
      staleSeat,
      { type: "play", card: handOf(table, staleSeat)[0] },
      { expectedVersion: version - 1 },
    );
    expect(errorCode(stale)).toBe("STALE_VERSION");
    expect(table.version()).toBe(version);

    await playToCompletion(table);
    for (const s of table.seats) {
      expect(s.latest?.status).toBe("COMPLETED");
      expect(s.latest?.outcome?.winnerSeats.length).toBe(1);
    }
    const final = view(table);
    expect(final.phase).toBe("complete");
    expect(Math.max(...final.scores)).toBeGreaterThanOrEqual(51);
    expect(final.lastHand).not.toBeNull();

    assertPrivateDelivery(table);
    expect(assertHandsIsolatedPerVersion(table)).toBeGreaterThan(50);
    const owner = table.seats[0];
    if (!owner) throw new Error("missing seat 0");
    const room = await emitOk<RoomSnapshot | null>(owner.socket, "room:sync", {});
    expect(room?.status).toBe("WAITING");
  });

  test("4 players with partners complete with team scores", async () => {
    const table = await startGame<PistiPlayerView>(ctx, "pisti", 4, {
      gameConfig: { targetScore: 51, partners: true },
    });
    tables.push(table);
    expect(view(table).partners).toBe(true);
    expect(view(table).sideOfSeat).toEqual([0, 1, 0, 1]);
    expect(view(table).stockCount).toBe(32);
    await playToCompletion(table);
    const outcome = table.seats[0]?.latest?.outcome;
    expect(outcome?.teamScores).toBeDefined();
    expect(outcome?.winnerSeats).toHaveLength(2);
    expect([
      [0, 2],
      [1, 3],
    ]).toContainEqual([...(outcome?.winnerSeats ?? [])].sort());
    assertPrivateDelivery(table);
    expect(assertHandsIsolatedPerVersion(table)).toBeGreaterThan(100);
  });

  test("4 individuals start with four sides", async () => {
    const table = await startGame<PistiPlayerView>(ctx, "pisti", 4, { gameConfig: { partners: false } });
    tables.push(table);
    expect(view(table).partners).toBe(false);
    expect(view(table).scores).toEqual([0, 0, 0, 0]);
    const seat = turnOf(table);
    await table.actOk(seat, { type: "play", card: handOf(table, seat)[0] });
    assertPrivateDelivery(table);
  });

  test("3 players cannot start and invalid configs are refused", async () => {
    await expect(startGame<PistiPlayerView>(ctx, "pisti", 3)).rejects.toThrow();
    await expect(startGame<PistiPlayerView>(ctx, "pisti", 2, { gameConfig: { targetScore: 100 } })).rejects.toThrow();
  });

  test("a restarted server serves the same projection and play continues", async () => {
    const table = await startGame<PistiPlayerView>(ctx, "pisti", 2);
    tables.push(table);
    for (let i = 0; i < 3; i++) {
      const seat = turnOf(table);
      await table.actOk(seat, { type: "play", card: handOf(table, seat)[0] });
    }
    const before = table.seats.map((s) => s.latest as Msg);

    const restarted = await startTestServer({}, { socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
    const sockets = await Promise.all(table.seats.map((s) => connectSocket(restarted, s.user.cookie)));
    try {
      const synced: Msg[] = [];
      for (const [i, socket] of sockets.entries()) {
        const snapshot = await emitOk<Msg>(socket, "game:sync", {});
        expect(snapshot.version).toBe(before[i]?.version as number);
        expect(snapshot.view).toEqual(before[i]?.view as PistiPlayerView);
        synced.push(snapshot);
      }
      const seat = (synced[0] as Msg).view.turn as number;
      const actor = synced[seat] as Msg;
      const res = await emit<{ version: number }>(sockets[seat] as (typeof sockets)[number], "game:action", {
        gameSessionId: actor.gameSessionId,
        actionId: crypto.randomUUID(),
        expectedVersion: actor.version,
        action: { type: "play", card: actor.view.hand[0] },
      });
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.data.version).toBe(actor.version + 1);
    } finally {
      for (const s of sockets) s.close();
      await restarted.stop();
    }
  });
});
