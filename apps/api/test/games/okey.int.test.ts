import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SeededRng } from "@magdurlar/game-engine";
import { findOkeyFinish, leastUsefulTile, tileUsefulness } from "@magdurlar/game-okey";
import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import { handTileValue, type Okey101PlayerView, type OkeyPlayerView, previousSeat } from "@magdurlar/shared/games/okey";
import { assertPrivateDelivery, type GameTable, startGame, until } from "../helpers/game-flow.ts";
import {
  connectSocket,
  emit,
  emitOk,
  errorCode,
  resetState,
  startTestServer,
  type TestContext,
} from "../helpers/server.ts";

type AnyView = OkeyPlayerView | Okey101PlayerView;

let ctx: TestContext;
const tables: GameTable<AnyView>[] = [];

beforeAll(async () => {
  ctx = await startTestServer(
    {},
    { rng: new SeededRng(4105), socketRateLimit: { capacity: 500, refillPerSecond: 500 } },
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

function view(table: GameTable<AnyView>, seat: number): AnyView {
  const v = table.seats[seat]?.latest?.view;
  if (!v) throw new Error(`no view for seat ${seat}`);
  return v;
}

function turn(table: GameTable<AnyView>): number {
  const t = view(table, 0).turn;
  if (t === null) throw new Error("no seat to act");
  return t;
}

/** Tile ids a view exposes: own rack, discards, table melds and the indicator. */
function tilesIn(v: AnyView): Set<number> {
  const out = new Set<number>([v.indicator, ...v.rack, ...v.discards.flat()]);
  if (v.variant === "okey-101") for (const m of v.table) for (const t of m.tiles) out.add(t);
  return out;
}

/**
 * For every version, a seat's rack never appears in another seat's push of the same version, and every
 * push carries exactly one rack (its own).
 */
function assertRacksPrivatePerVersion(table: GameTable<AnyView>): number {
  let compared = 0;
  const byVersion = new Map<number, Map<number, GameStateMessage<AnyView>>>();
  for (const player of table.seats) {
    for (const push of player.pushes) {
      const entry = byVersion.get(push.version) ?? new Map<number, GameStateMessage<AnyView>>();
      entry.set(player.seat, push);
      byVersion.set(push.version, entry);
      expect(Object.keys(push.view).filter((k) => k === "rack" || k === "racks" || k === "stock")).toEqual(["rack"]);
    }
  }
  for (const pushes of byVersion.values()) {
    for (const [owner, own] of pushes) {
      for (const [other, push] of pushes) {
        if (other === owner) continue;
        const visible = tilesIn(push.view);
        for (const tile of own.view.rack) expect(visible.has(tile)).toBe(false);
        compared++;
      }
    }
  }
  return compared;
}

/** Deterministic directed Okey strategy using only the acting seat's own projection. */
function okeyMove(v: OkeyPlayerView): Record<string, unknown> {
  if (v.phase === "draw") {
    const top = v.discards[previousSeat(v.seat)]?.at(-1);
    const take =
      v.canTakeDiscard &&
      top !== undefined &&
      (findOkeyFinish([...v.rack, top], v.okey) !== null || tileUsefulness(top, v.rack, v.okey) >= 4);
    return { type: "draw", from: take ? "discard" : "stock" };
  }
  const finish = findOkeyFinish(v.rack, v.okey);
  if (finish) return { type: "finish", discard: finish.discard, groups: finish.groups };
  return { type: "discard", tile: leastUsefulTile(v.rack, v.okey) };
}

async function roomStatus(table: GameTable<AnyView>): Promise<string | undefined> {
  const owner = table.seats[0];
  if (!owner) throw new Error("missing seat 0");
  const room = await emitOk<RoomSnapshot | null>(owner.socket, "room:sync", {});
  return room?.status;
}

describe("okey over the API", () => {
  test("private delivery, a scripted legal sequence and rejected actions", async () => {
    const table = await startGame<AnyView>(ctx, "okey", 4);
    tables.push(table);
    for (const s of table.seats) {
      const v = view(table, s.seat);
      expect(v.variant).toBe("okey");
      expect(v.seat).toBe(s.seat);
      expect(v.rack.length).toBe(v.rackCounts[s.seat] as number);
    }
    const first = turn(table);
    const other = (first + 1) % 4;
    const before = table.version();

    // Out of turn, illegal (draw while the 15-tile player must discard), malformed, wrong session, stale.
    expect(errorCode(await table.act(other, { type: "draw", from: "stock" }))).toBe("NOT_YOUR_TURN");
    const illegal = await table.act(first, { type: "draw", from: "stock" });
    expect(errorCode(illegal)).toBe("ILLEGAL_ACTION");
    if (!illegal.ok) expect(illegal.error.message).toContain("taş atın");
    expect(errorCode(await table.act(first, { type: "draw", from: "table" }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(first, { type: "discard", tile: 999 }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(first, { type: "discard", tile: view(table, other).rack[0] }))).toBe(
      "ILLEGAL_ACTION",
    );
    const tile = view(table, first).rack[0] as number;
    expect(errorCode(await table.act(first, { type: "discard", tile }, { gameSessionId: crypto.randomUUID() }))).toBe(
      "STALE_VERSION",
    );
    expect(errorCode(await table.act(first, { type: "discard", tile }, { expectedVersion: before + 3 }))).toBe(
      "STALE_VERSION",
    );
    expect(table.version()).toBe(before);

    // Scripted: discard, the next seat takes it, then discards; versions increase.
    const v1 = await table.actOk(first, { type: "discard", tile });
    expect(v1).toBe(before + 1);
    const v2 = await table.actOk(other, { type: "draw", from: "discard" });
    expect(view(table, other).rack).toContain(tile);
    expect(view(table, first).discards[first]).toEqual([]);
    const v3 = await table.actOk(other, { type: "discard", tile: view(table, other).rack[0] });
    expect([v1, v2, v3]).toEqual([before + 1, before + 2, before + 3]);

    assertPrivateDelivery(table);
    expect(assertRacksPrivatePerVersion(table)).toBeGreaterThan(0);
  });

  // startingPoints 10 needs about five finished hands; a void hand is re-dealt. Seed 4105 (server rng)
  // completes with the directed strategy well within the bound below.
  test("a directed strategy completes a game with startingPoints 10", async () => {
    const table = await startGame<AnyView>(ctx, "okey", 4, { gameConfig: { startingPoints: 10 } });
    tables.push(table);
    let actions = 0;
    while (table.seats[0]?.latest?.status === "ACTIVE") {
      if (++actions > 3_000) throw new Error("okey game did not finish within 3000 actions; pick another seed");
      const seat = turn(table);
      const v = view(table, seat);
      if (v.variant !== "okey") throw new Error("unexpected variant");
      await table.actOk(seat, okeyMove(v));
    }
    for (const s of table.seats) {
      expect(s.latest?.status).toBe("COMPLETED");
      expect(s.latest?.outcome).not.toBeNull();
    }
    const final = view(table, 0);
    if (final.variant !== "okey") throw new Error("unexpected variant");
    expect(final.points.some((p) => p <= 0)).toBe(true);
    const best = Math.max(...final.points);
    expect(table.seats[0]?.latest?.outcome?.winnerSeats).toEqual(
      final.points.flatMap((p, seat) => (p === best ? [seat] : [])),
    );
    assertPrivateDelivery(table);
    assertRacksPrivatePerVersion(table);
    expect(await roomStatus(table)).toBe("WAITING");
  }, 120_000);

  test("after a server restart game:sync returns the same projection and play continues", async () => {
    const table = await startGame<AnyView>(ctx, "okey", 4);
    tables.push(table);
    const first = turn(table);
    await table.actOk(first, { type: "discard", tile: view(table, first).rack[0] });
    await table.actOk((first + 1) % 4, { type: "draw", from: "stock" });
    const before = table.seats.map((s) => s.latest as GameStateMessage<AnyView>);

    const restarted = await startTestServer({}, { socketRateLimit: { capacity: 500, refillPerSecond: 500 } });
    const sockets = await Promise.all(table.seats.map((s) => connectSocket(restarted, s.user.cookie)));
    try {
      const synced = await Promise.all(sockets.map((s) => emitOk<GameStateMessage<AnyView>>(s, "game:sync", {})));
      synced.forEach((snapshot, i) => {
        expect(snapshot.version).toBe(before[i]?.version as number);
        expect(snapshot.seat).toBe(before[i]?.seat as number);
        expect(snapshot.view).toEqual(before[i]?.view as AnyView);
      });
      const actorIndex = synced.findIndex((m) => m.seat === m.view.turn);
      const actor = synced[actorIndex] as GameStateMessage<AnyView>;
      const pushed = new Promise<GameStateMessage<AnyView>>((resolve) =>
        sockets[actorIndex]?.once("game:state", (m) => resolve(m as GameStateMessage<AnyView>)),
      );
      const res = await emit<{ version: number }>(sockets[actorIndex] as (typeof sockets)[number], "game:action", {
        gameSessionId: actor.gameSessionId,
        actionId: crypto.randomUUID(),
        expectedVersion: actor.version,
        action: { type: "discard", tile: actor.view.rack[0] },
      });
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.data.version).toBe(actor.version + 1);
      const next = await pushed;
      expect(next.view.rack).not.toContain(actor.view.rack[0] as number);
    } finally {
      for (const s of sockets) s.close();
      await restarted.stop();
    }
  });
});

describe("101 okey over the API", () => {
  test("pairs mode, one hand: plays to completion with team scores and private delivery", async () => {
    const table = await startGame<AnyView>(ctx, "okey-101", 4, { gameConfig: { pairs: true, hands: 1 } });
    tables.push(table);
    const start = view(table, 0);
    if (start.variant !== "okey-101") throw new Error("unexpected variant");
    expect(start.teams).toEqual([0, 1, 0, 1]);
    const first = turn(table);
    const before = table.version();
    expect(errorCode(await table.act(first, { type: "draw" }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(first, { type: "open", melds: [[1, 2]] }))).toBe("ILLEGAL_ACTION");
    expect(errorCode(await table.act(first, { type: "draw", from: "discard" }))).toBe("VALIDATION_ERROR");
    expect(errorCode(await table.act(first, { type: "open", melds: [[1, 2, 3]], extra: true }))).toBe(
      "VALIDATION_ERROR",
    );
    expect(errorCode(await table.act((first + 2) % 4, { type: "discard", tile: 0 }))).toBe("NOT_YOUR_TURN");
    expect(table.version()).toBe(before);

    // Directed: draw, then discard the lowest-value tile that is not an okey. The hand ends by stock exhaustion.
    let actions = 0;
    while (table.seats[0]?.latest?.status === "ACTIVE") {
      if (++actions > 200) throw new Error("101 hand did not end");
      const seat = turn(table);
      const v = view(table, seat);
      if (v.variant !== "okey-101") throw new Error("unexpected variant");
      if (v.phase === "draw") {
        await table.actOk(seat, { type: "draw" });
        continue;
      }
      const tile = [...v.rack].sort((a, b) => handTileValue(a, v.okey) - handTileValue(b, v.okey) || a - b)[0];
      await table.actOk(seat, { type: "discard", tile });
    }
    const outcome = table.seats[0]?.latest?.outcome;
    expect(outcome?.teamScores).toBeDefined();
    const teamScores = outcome?.teamScores as Record<number, number>;
    const best = Math.min(...Object.values(teamScores));
    const winningTeams = Object.entries(teamScores)
      .filter(([, v]) => v === best)
      .map(([k]) => Number(k));
    expect(outcome?.winnerSeats).toEqual([0, 1, 2, 3].filter((s) => winningTeams.includes(s % 2)));
    assertPrivateDelivery(table);
    assertRacksPrivatePerVersion(table);
    await until(() => table.seats.every((s) => s.latest?.status === "COMPLETED"));
    expect(await roomStatus(table)).toBe("WAITING");
  }, 60_000);
});
