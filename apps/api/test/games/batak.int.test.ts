import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SeededRng } from "@magdurlar/game-engine";
import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import type { BatakAction, BatakPlayerView } from "@magdurlar/shared/games/batak";
import { nextMinBid } from "@magdurlar/shared/games/batak";
import { assertPrivateDelivery, type GameTable, startGame, until } from "../helpers/game-flow.ts";
import {
  type ClientSocket,
  connectSocket,
  emit,
  emitOk,
  errorCode,
  resetState,
  startTestServer,
  type TestContext,
} from "../helpers/server.ts";

type Msg = GameStateMessage<BatakPlayerView>;

let ctx: TestContext;
const tables: GameTable<BatakPlayerView>[] = [];

beforeAll(async () => {
  ctx = await startTestServer(
    {},
    { rng: new SeededRng(4242), socketRateLimit: { capacity: 500, refillPerSecond: 500 } },
  );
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

async function start(gameId: "ihaleli-batak" | "esli-batak", hands: 4 | 8 | 12 = 4) {
  const table = await startGame<BatakPlayerView>(ctx, gameId, 4, { gameConfig: { hands } });
  tables.push(table);
  return table;
}

/** A simple legal move for the seat whose turn it is, derived only from that seat's own projection. */
function chooseAction(view: BatakPlayerView): BatakAction {
  if (view.phase === "bidding") {
    const highest = view.auction?.highestBid ?? null;
    // The first bidder opens at the minimum; the others pass. If everybody passes the last seat must bid.
    if (highest === null && view.auction?.passed.length === 3) return { type: "bid", amount: nextMinBid(view) };
    if (highest === null && view.auction?.passed.length === 0) return { type: "bid", amount: nextMinBid(view) };
    return { type: "pass" };
  }
  if (view.phase === "trump") return { type: "trump", suit: "S" };
  return { type: "play", card: view.legalCards[0] as BatakAction extends { card: infer C } ? C : never };
}

function activeSeat(table: GameTable<BatakPlayerView>): number {
  const turn = table.seats[0]?.latest?.view.turn;
  if (turn === null || turn === undefined) throw new Error("no active seat");
  return turn;
}

/** At every version, no seat's push contains a card held by another seat at that same version. */
function assertNoCrossSeatLeaks(table: GameTable<BatakPlayerView>): void {
  const versions = new Set(table.seats.flatMap((s) => s.pushes.map((p) => p.version)));
  for (const version of versions) {
    const pushes = table.seats.map((s) => s.pushes.find((p) => p.version === version));
    for (const owner of pushes) {
      if (!owner) continue;
      for (const other of pushes) {
        if (!other || other === owner) continue;
        // The previous trick is public; after a new deal its cards may legitimately recur in a hand. Cards in the
        // current trick were played, so they can never be in a hand at the same version.
        const raw = JSON.stringify({ ...other.view, lastTrick: null });
        for (const card of owner.view.hand) {
          expect(
            raw.includes(`"${card}"`),
            `v${version}: seat ${owner.seat} card ${card} visible to seat ${other.seat}`,
          ).toBe(false);
        }
        expect(Object.keys(other.view)).not.toContain("hands_private");
      }
    }
  }
}

async function playToEnd(table: GameTable<BatakPlayerView>, onTurn?: (seat: number) => Promise<void>): Promise<void> {
  let guard = 0;
  while (table.seats[0]?.latest?.status === "ACTIVE") {
    if (guard++ > 1_500) throw new Error("game did not finish");
    const seat = activeSeat(table);
    await onTurn?.(seat);
    const view = table.seats[seat]?.latest?.view as BatakPlayerView;
    await table.actOk(seat, chooseAction(view));
  }
}

describe("İhaleli Batak over the socket API", () => {
  test("each seat receives only its own projection; a full game completes and the room returns to WAITING", async () => {
    const table = await start("ihaleli-batak");
    // Initial projections: own 13-card hand, no overlap between hands, spectator-safe public fields.
    const hands = table.seats.map((s) => s.latest?.view.hand ?? []);
    expect(hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(hands.flat()).size).toBe(52);
    for (const s of table.seats) {
      expect(s.latest?.view.seat).toBe(s.seat);
      expect(s.latest?.view.phase).toBe("bidding");
      expect(s.latest?.view.minBid).toBe(5);
    }

    const versionBefore = table.version();
    let illegalProbes = 0;
    await playToEnd(table, async (seat) => {
      const view = table.seats[seat]?.latest?.view as BatakPlayerView;
      if (view.phase !== "playing" || illegalProbes >= 3) return;
      const forbidden = view.hand.find((card) => !view.legalCards.includes(card));
      if (!forbidden) return;
      const version = table.version();
      const res = await table.act(seat, { type: "play", card: forbidden });
      expect(errorCode(res)).toBe("ILLEGAL_ACTION");
      if (!res.ok) expect(res.error.message).toMatch(/[ıİşğüöçŞĞÜÖÇ]|zorundasınız|Koz/);
      expect(table.version()).toBe(version);
      illegalProbes++;
    });
    expect(illegalProbes).toBeGreaterThan(0);
    expect(table.version()).toBeGreaterThan(versionBefore);

    for (const s of table.seats) {
      expect(s.latest?.status).toBe("COMPLETED");
      expect(s.latest?.outcome?.winnerSeats.length).toBeGreaterThan(0);
      expect(s.latest?.view.phase).toBe("complete");
      expect(s.latest?.view.handResults).toHaveLength(4);
    }
    assertPrivateDelivery(table);
    assertNoCrossSeatLeaks(table);
    const owner = table.seats[0];
    if (!owner) throw new Error("missing seat 0");
    await until(() => true);
    const room = await emitOk<RoomSnapshot | null>(owner.socket, "room:sync", {});
    expect(room?.status).toBe("WAITING");
  });

  test("scripted auction: versions increase; out-of-turn, illegal, malformed, wrong-session and stale actions are rejected", async () => {
    const table = await start("ihaleli-batak");
    const first = activeSeat(table);
    const second = (first + 1) % 4;
    const before = table.version();

    // Out of turn.
    expect(errorCode(await table.act(second, { type: "bid", amount: 5 }))).toBe("NOT_YOUR_TURN");
    // Below the minimum, above the maximum, a play during the auction, trump too early.
    expect(errorCode(await table.act(first, { type: "bid", amount: 4 }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(first, { type: "bid", amount: 14 }))).toBe("ILLEGAL_ACTION");
    const card = table.seats[first]?.latest?.view.hand[0];
    expect(errorCode(await table.act(first, { type: "play", card }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(first, { type: "trump", suit: "H" }))).toBe("ILLEGAL_ACTION");
    // Malformed.
    expect(errorCode(await table.act(first, { type: "bid", amount: "5" }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(first, { type: "play", card: "Z9" }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(first, { type: "bid", amount: 5, seat: second }))).toBe("VALIDATION_ERROR");
    // Wrong session and stale version.
    expect(
      errorCode(await table.act(first, { type: "bid", amount: 5 }, { gameSessionId: crypto.randomUUID() })),
    ).not.toBeNull();
    expect(errorCode(await table.act(first, { type: "bid", amount: 5 }, { expectedVersion: before + 3 }))).toBe(
      "STALE_VERSION",
    );
    expect(table.version()).toBe(before);

    // Accepted sequence: bid, pass, pass, pass -> contract and trump selection.
    const v1 = await table.actOk(first, { type: "bid", amount: 6 });
    expect(v1).toBeGreaterThan(before);
    const v2 = await table.actOk(second, { type: "pass" });
    // A passed seat cannot bid again, even when the turn wraps.
    const third = (first + 2) % 4;
    const v3 = await table.actOk(third, { type: "pass" });
    const fourth = (first + 3) % 4;
    const v4 = await table.actOk(fourth, { type: "pass" });
    expect([v1, v2, v3, v4]).toEqual([v1, v1 + 1, v1 + 2, v1 + 3]);
    for (const s of table.seats) {
      expect(s.latest?.view.phase).toBe("trump");
      expect(s.latest?.view.contract).toEqual({ seat: first, bid: 6 });
    }
    // Only the bidder names trumps.
    expect(errorCode(await table.act(second, { type: "trump", suit: "S" }))).toBe("NOT_YOUR_TURN");
    await table.actOk(first, { type: "trump", suit: "H" });
    for (const s of table.seats) {
      expect(s.latest?.view.phase).toBe("playing");
      expect(s.latest?.view.trump).toBe("H");
      expect(s.latest?.view.turn).toBe(first);
    }
    // The leader's legal cards exclude trumps until trump is broken (unless only trumps are held).
    const lead = table.seats[first]?.latest?.view as BatakPlayerView;
    const nonTrump = lead.hand.filter((c) => !c.startsWith("H"));
    if (nonTrump.length > 0) {
      const trumpCard = lead.hand.find((c) => c.startsWith("H"));
      if (trumpCard)
        expect(errorCode(await table.act(first, { type: "play", card: trumpCard }))).toBe("ILLEGAL_ACTION");
    }
    assertPrivateDelivery(table);
  });

  test("a spectator-free private room never leaks hands: every push is checked per version", async () => {
    const table = await start("ihaleli-batak");
    for (let i = 0; i < 12; i++) {
      const seat = activeSeat(table);
      await table.actOk(seat, chooseAction(table.seats[seat]?.latest?.view as BatakPlayerView));
    }
    assertPrivateDelivery(table);
    assertNoCrossSeatLeaks(table);
  });
});

describe("Eşli Batak over the socket API", () => {
  test("partners are seated opposite, the game completes with team scores", async () => {
    const table = await start("esli-batak");
    for (const s of table.seats) {
      expect(s.latest?.view.variant).toBe("esli");
      expect(s.latest?.view.minBid).toBe(7);
      expect(s.latest?.view.teams).toEqual([0, 1, 0, 1]);
    }
    // The minimum bid differs from İhaleli: 6 is rejected.
    const first = activeSeat(table);
    expect(errorCode(await table.act(first, { type: "bid", amount: 6 }))).toBe("ILLEGAL_ACTION");
    await playToEnd(table);
    for (const s of table.seats) {
      expect(s.latest?.status).toBe("COMPLETED");
      const outcome = s.latest?.outcome;
      expect(outcome?.teamScores).toBeDefined();
      expect(outcome?.winnerSeats.length).toBeGreaterThan(0);
      const winners = new Set(outcome?.winnerSeats.map((w) => w % 2));
      expect(winners.size).toBe(outcome?.winnerSeats.length === 4 ? 2 : 1);
    }
    assertPrivateDelivery(table);
    assertNoCrossSeatLeaks(table);
  });
});

describe("restart and reconnection", () => {
  test("after a server restart game:sync returns the same projection and play continues to the end", async () => {
    const table = await start("ihaleli-batak");
    // Play through the auction and into the first tricks.
    for (let i = 0; i < 14; i++) {
      const seat = activeSeat(table);
      await table.actOk(seat, chooseAction(table.seats[seat]?.latest?.view as BatakPlayerView));
    }
    const before = table.seats.map((s) => s.latest as Msg);
    expect(before[0]?.view.phase).toBe("playing");

    const restarted = await startTestServer(
      {},
      { rng: new SeededRng(99), socketRateLimit: { capacity: 500, refillPerSecond: 500 } },
    );
    const sockets: ClientSocket[] = [];
    try {
      const latest: Msg[] = [];
      for (const [i, s] of table.seats.entries()) {
        const socket = await connectSocket(restarted, s.user.cookie);
        sockets.push(socket);
        socket.on("game:state", (m) => {
          latest[i] = m as Msg;
        });
        const snapshot = await emitOk<Msg>(socket, "game:sync", {});
        expect(snapshot.version).toBe(before[i]?.version as number);
        expect(snapshot.seat).toBe(s.seat);
        expect(snapshot.view).toEqual(before[i]?.view as BatakPlayerView);
        latest[i] = snapshot;
      }
      for (let guard = 0; latest[0]?.status === "ACTIVE"; guard++) {
        if (guard > 1_500) throw new Error("game did not finish after restart");
        const seat = latest[0]?.view.turn as number;
        const current = latest[seat] as Msg;
        const res = await emit<{ version: number }>(sockets[seat] as ClientSocket, "game:action", {
          gameSessionId: current.gameSessionId,
          actionId: crypto.randomUUID(),
          expectedVersion: current.version,
          action: chooseAction(current.view),
        });
        if (!res.ok) throw new Error(`rejected after restart: ${res.error.code} ${res.error.message}`);
        await until(() => latest.every((m) => m.version >= res.data.version));
      }
      expect(latest.every((m) => m.status === "COMPLETED" && m.outcome !== null)).toBe(true);
    } finally {
      for (const socket of sockets) socket.close();
      await restarted.stop();
    }
  });
});
