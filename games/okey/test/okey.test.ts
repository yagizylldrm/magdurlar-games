import { describe, expect, test } from "bun:test";
import { assertJsonRoundTrip, findKeyPaths, SeededRng } from "@magdurlar/game-engine/testing";
import {
  analyzeMeld,
  analyzePair,
  analyzeRun,
  analyzeSet,
  isWild,
  okeyFromIndicator,
  previousSeat,
  TILE_COUNT,
} from "@magdurlar/shared/games/okey";
import {
  dealTiles,
  findOkeyFinish,
  leastUsefulTile,
  OkeyActionSchema,
  OkeyConfigSchema,
  type OkeyState,
  okeyGame,
  tileUsefulness,
} from "../src/index.ts";
import { assertConservation, B, FALSE_JOKER, K, permuteHidden, R, SEATS, scriptedRng, tile, Y } from "./helpers.ts";

const game = okeyGame;

function setup(seed: number, config: Record<string, unknown> = {}): OkeyState {
  return game.setup({ seats: SEATS, config: OkeyConfigSchema.parse(config), rng: new SeededRng(seed) });
}

/** Indicator black 4, so the okey (wild) is black 5: tile(K, 5, 0) and tile(K, 5, 1). */
const INDICATOR = tile(K, 4);
const OKEY = okeyFromIndicator({ color: K, n: 4 });
const WILD = tile(K, 5);

function handState(racks: number[][], overrides: Partial<OkeyState> = {}): OkeyState {
  const used = new Set([...racks.flat(), INDICATOR]);
  const free = Array.from({ length: TILE_COUNT }, (_, i) => i).filter((t) => !used.has(t));
  return {
    variant: "okey",
    config: { startingPoints: 20 },
    seatCount: 4,
    phase: "discard",
    dealer: 3,
    turn: 0,
    handNumber: 1,
    indicator: INDICATOR,
    okey: OKEY,
    stock: free,
    racks,
    discards: [[], [], [], []],
    points: [20, 20, 20, 20],
    lastHand: null,
    ...overrides,
  };
}

function act(state: OkeyState, seat: number, action: unknown, seed = 1): OkeyState {
  const parsed = OkeyActionSchema.parse(action);
  const check = game.validate(state, seat, parsed);
  if (!check.ok) throw new Error(`rejected: ${check.message}`);
  return game.apply(structuredClone(state), seat, parsed, { rng: new SeededRng(seed) }).state;
}

function rejection(state: OkeyState, seat: number, action: unknown) {
  const check = game.validate(state, seat, OkeyActionSchema.parse(action));
  return check.ok ? null : check;
}

/** Filler racks for the other seats: 14 tiles each, disjoint from `used`. */
function fillerRacks(used: number[]): number[][] {
  const taken = new Set([...used, INDICATOR]);
  const free = Array.from({ length: TILE_COUNT }, (_, i) => i).filter((t) => !taken.has(t));
  return [free.slice(0, 14), free.slice(14, 28), free.slice(28, 42)];
}

// A normal finish: runs Y1-4, B10-13, R1-3 and the set 7 (Y, B, R); the 15th tile is discarded.
const MELD_GROUPS = [
  [tile(Y, 1), tile(Y, 2), tile(Y, 3), tile(Y, 4)],
  [tile(Y, 7), tile(B, 7), tile(R, 7)],
  [tile(B, 10), tile(B, 11), tile(B, 12), tile(B, 13)],
  [tile(R, 1), tile(R, 2), tile(R, 3)],
];
// Seven pairs (one completed by the wild tile).
const PAIR_GROUPS = [
  [tile(Y, 1, 0), tile(Y, 1, 1)],
  [tile(Y, 2, 0), tile(Y, 2, 1)],
  [tile(B, 3, 0), tile(B, 3, 1)],
  [tile(B, 4, 0), tile(B, 4, 1)],
  [tile(R, 5, 0), tile(R, 5, 1)],
  [tile(R, 6, 0), tile(R, 6, 1)],
  [tile(Y, 9), WILD],
];

function finishState(groups: number[][], discard: number, points = [20, 20, 20, 20]): OkeyState {
  const winner = [...groups.flat(), discard];
  return handState([winner, ...fillerRacks(winner)], { points });
}

describe("okey: config and setup", () => {
  test("config defaults and validation", () => {
    expect(OkeyConfigSchema.parse(undefined)).toEqual({ startingPoints: 20 });
    expect(OkeyConfigSchema.parse({})).toEqual({ startingPoints: 20 });
    expect(OkeyConfigSchema.parse({ startingPoints: 10 })).toEqual({ startingPoints: 10 });
    expect(OkeyConfigSchema.parse({ startingPoints: 30 })).toEqual({ startingPoints: 30 });
    for (const bad of [{ startingPoints: 15 }, { startingPoints: "20" }, { startingPoints: 0 }, { extra: 1 }]) {
      expect(OkeyConfigSchema.safeParse(bad).success).toBe(false);
    }
  });

  test("definition matches the catalog and needs 4 seats", () => {
    expect(game.id).toBe("okey");
    expect(game.minPlayers).toBe(4);
    expect(game.maxPlayers).toBe(4);
    expect(game.meta).toBeUndefined();
    expect(game.checkSeats?.({ startingPoints: 20 }, 4)).toBeNull();
    expect(game.checkSeats?.({ startingPoints: 20 }, 3)).toBeString();
  });

  test("deal: 15 tiles after the dealer, 14 for the others, 106-tile conservation", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const s = setup(seed, { startingPoints: 10 });
      const first = (s.dealer + 1) % 4;
      expect(s.turn).toBe(first);
      expect(s.phase).toBe("discard");
      expect(s.racks.map((r) => r.length)).toEqual([0, 1, 2, 3].map((seat) => (seat === first ? 15 : 14)));
      expect(s.stock.length).toBe(106 - 57 - 1);
      expect(s.points).toEqual([10, 10, 10, 10]);
      expect(s.indicator).toBeLessThan(104);
      assertConservation([[s.indicator], s.stock, ...s.racks]);
    }
    const dealers = new Set(Array.from({ length: 40 }, (_, i) => setup(i + 1).dealer));
    expect(dealers.size).toBe(4);
  });

  test("indicator: okey is the same colour + 1 and 13 wraps to 1", () => {
    expect(okeyFromIndicator({ color: Y, n: 4 })).toEqual({ color: Y, n: 5 });
    expect(okeyFromIndicator({ color: R, n: 13 })).toEqual({ color: R, n: 1 });
    expect(isWild(tile(R, 1, 1), { color: R, n: 1 })).toBe(true);
    expect(isWild(FALSE_JOKER, { color: R, n: 1 })).toBe(false);
  });

  test("indicator: a false joker is redrawn", () => {
    // Identity shuffle; the first draw hits 104 (false joker), the redraw picks tile 12 (Y13).
    const deal = dealTiles(scriptedRng([104, 105, 12]), 0, 4, 14);
    expect(deal.indicator).toBe(12);
    expect(deal.okey).toEqual({ color: Y, n: 1 });
    expect(deal.racks[1]?.length).toBe(15);
    assertConservation([[deal.indicator], deal.stock, ...deal.racks]);
  });
});

describe("okey: melds", () => {
  test("runs: same colour, consecutive, 12-13-1 valid, 13-1-2 invalid", () => {
    expect(analyzeRun([tile(Y, 3), tile(Y, 4), tile(Y, 5)], OKEY)?.start).toBe(3);
    expect(analyzeRun([tile(Y, 12), tile(Y, 13), tile(Y, 1)], OKEY)?.start).toBe(12);
    expect(analyzeRun([tile(Y, 13), tile(Y, 1), tile(Y, 2)], OKEY)).toBeNull();
    expect(analyzeRun([tile(Y, 3), tile(B, 4), tile(Y, 5)], OKEY)).toBeNull();
    expect(analyzeRun([tile(Y, 3), tile(Y, 5), tile(Y, 6)], OKEY)).toBeNull();
    expect(analyzeRun([tile(Y, 3), tile(Y, 4)], OKEY)).toBeNull();
    expect(analyzeRun([tile(Y, 3, 0), tile(Y, 3, 1), tile(Y, 4)], OKEY)).toBeNull();
  });

  test("sets: same number, distinct colours, 3-4 tiles", () => {
    expect(analyzeSet([tile(Y, 7), tile(B, 7), tile(R, 7)], OKEY)).not.toBeNull();
    expect(analyzeSet([tile(Y, 7), tile(B, 7), tile(R, 7), tile(K, 7)], OKEY)).not.toBeNull();
    expect(analyzeSet([tile(Y, 7, 0), tile(Y, 7, 1), tile(R, 7)], OKEY)).toBeNull();
    expect(analyzeSet([tile(Y, 7), tile(B, 8), tile(R, 7)], OKEY)).toBeNull();
  });

  test("okey tiles are wild in runs and sets; false jokers stand for the okey", () => {
    expect(analyzeRun([tile(Y, 1), WILD, tile(Y, 3)], OKEY)?.tiles).toEqual([tile(Y, 1), WILD, tile(Y, 3)]);
    // Highest value: 11-12-13 (36) rather than 12-13-1 (26).
    expect(analyzeRun([tile(Y, 12), tile(Y, 13), WILD], OKEY)?.start).toBe(11);
    expect(analyzeRun([tile(Y, 13), tile(Y, 1), WILD], OKEY)?.start).toBe(12);
    expect(analyzeSet([tile(Y, 9), WILD, tile(R, 9)], OKEY)).not.toBeNull();
    // The false joker is black 5 here: it fits a black 4-5-6 run, not as a wild elsewhere.
    expect(analyzeRun([tile(K, 4, 1), FALSE_JOKER, tile(K, 6)], OKEY)).not.toBeNull();
    expect(analyzeRun([tile(Y, 1), FALSE_JOKER, tile(Y, 3)], OKEY)).toBeNull();
    expect(analyzeSet([FALSE_JOKER, tile(Y, 5), tile(B, 5)], OKEY)).not.toBeNull();
    expect(analyzeMeld([tile(Y, 1), tile(Y, 2)], OKEY)).toBeNull();
  });

  test("pairs: identical tiles, wild matches anything", () => {
    expect(analyzePair([tile(Y, 1, 0), tile(Y, 1, 1)], OKEY)).not.toBeNull();
    expect(analyzePair([tile(Y, 1), WILD], OKEY)).not.toBeNull();
    expect(analyzePair([tile(Y, 1), tile(B, 1)], OKEY)).toBeNull();
    expect(analyzePair([tile(K, 5, 0), FALSE_JOKER], OKEY)).not.toBeNull();
  });
});

describe("okey: turn rules", () => {
  test("the 15-tile player discards first without drawing", () => {
    const s = setup(3);
    const first = s.turn;
    expect(rejection(s, first, { type: "draw", from: "stock" })?.code).toBe("ILLEGAL_ACTION");
    const tileToDiscard = s.racks[first]?.[0] as number;
    const next = act(s, first, { type: "discard", tile: tileToDiscard });
    expect(next.turn).toBe((first + 1) % 4);
    expect(next.phase).toBe("draw");
    expect(next.discards[first]).toEqual([tileToDiscard]);
  });

  test("draw from the stock or take the previous seat's last discard, then discard", () => {
    let s = setup(4);
    const first = s.turn;
    const thrown = s.racks[first]?.[2] as number;
    s = act(s, first, { type: "discard", tile: thrown });
    const seat = s.turn;
    expect(rejection(s, seat, { type: "discard", tile: s.racks[seat]?.[0] })?.code).toBe("ILLEGAL_ACTION");
    const taken = act(s, seat, { type: "draw", from: "discard" });
    expect(taken.racks[seat]).toContain(thrown);
    expect(taken.discards[first]).toEqual([]);
    expect(taken.phase).toBe("discard");
    expect(rejection(taken, seat, { type: "draw", from: "stock" })?.code).toBe("ILLEGAL_ACTION");
    const drew = act(s, seat, { type: "draw", from: "stock" });
    expect(drew.stock.length).toBe(s.stock.length - 1);
    expect(drew.racks[seat]?.length).toBe(15);
  });

  test("rejects out-of-turn play, empty discard piles and tiles not in the rack", () => {
    const s = setup(5);
    const other = (s.turn + 1) % 4;
    expect(rejection(s, other, { type: "discard", tile: s.racks[other]?.[0] })?.code).toBe("NOT_YOUR_TURN");
    expect(rejection(s, s.turn, { type: "discard", tile: s.racks[other]?.[0] })?.message).toBe(
      "Bu taş ıstakanızda değil.",
    );
    const afterFirst = act(s, s.turn, { type: "discard", tile: s.racks[s.turn]?.[0] });
    // The next seat may take only from its own left; skip: the seat after that has an empty pile to its left.
    const drawn = act(afterFirst, afterFirst.turn, { type: "draw", from: "stock" });
    const next = act(drawn, drawn.turn, { type: "discard", tile: drawn.racks[drawn.turn]?.[0] });
    const emptyPile = handState(next.racks, { ...next, discards: [[], [], [], []] });
    expect(rejection(emptyPile, emptyPile.turn, { type: "draw", from: "discard" })?.message).toBe(
      "Alınacak atılmış taş yok.",
    );
  });

  test("malformed actions are rejected by the schema", () => {
    for (const bad of [
      { type: "draw" },
      { type: "draw", from: "table" },
      { type: "discard", tile: 106 },
      { type: "discard", tile: -1 },
      { type: "discard", tile: 1.5 },
      { type: "discard", tile: 3, seat: 1 },
      { type: "finish", discard: 3 },
      { type: "finish", discard: 3, groups: [] },
      { type: "open", melds: [[1, 2, 3]] },
    ]) {
      expect(OkeyActionSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("okey: finishing and scoring", () => {
  test("normal finish: every other player loses 2 and a new hand is dealt", () => {
    const s = finishState(MELD_GROUPS, tile(R, 9));
    const next = act(s, 0, { type: "finish", discard: tile(R, 9), groups: MELD_GROUPS });
    expect(next.points).toEqual([20, 18, 18, 18]);
    expect(next.lastHand).toEqual({ winner: 0, how: "melds", deltas: [0, -2, -2, -2], okeyDiscard: false });
    expect(next.handNumber).toBe(2);
    expect(next.dealer).toBe(0);
    expect(next.turn).toBe(1);
    assertConservation([[next.indicator], next.stock, ...next.racks]);
  });

  test("seven pairs doubles the loss", () => {
    const s = finishState(PAIR_GROUPS, tile(R, 13));
    const next = act(s, 0, { type: "finish", discard: tile(R, 13), groups: PAIR_GROUPS });
    expect(next.points).toEqual([20, 16, 16, 16]);
    expect(next.lastHand?.how).toBe("pairs");
  });

  test("an okey discard doubles the loss, and stacks with seven pairs", () => {
    const meldFinish = act(finishState(MELD_GROUPS, WILD), 0, { type: "finish", discard: WILD, groups: MELD_GROUPS });
    expect(meldFinish.points).toEqual([20, 16, 16, 16]);
    expect(meldFinish.lastHand?.okeyDiscard).toBe(true);
    const pairs = PAIR_GROUPS.slice(0, 6).concat([[tile(Y, 9, 0), tile(Y, 9, 1)]]);
    const stacked = act(finishState(pairs, WILD), 0, { type: "finish", discard: WILD, groups: pairs });
    expect(stacked.points).toEqual([20, 12, 12, 12]);
  });

  test("invalid finishing groups are rejected", () => {
    const s = finishState(MELD_GROUPS, tile(R, 9));
    const wrongRun = [
      [tile(Y, 1), tile(Y, 2), tile(Y, 3)],
      [tile(Y, 4), tile(Y, 7), tile(B, 7), tile(R, 7)],
      ...MELD_GROUPS.slice(2),
    ];
    expect(rejection(s, 0, { type: "finish", discard: tile(R, 9), groups: wrongRun })?.code).toBe("ILLEGAL_ACTION");
    expect(rejection(s, 0, { type: "finish", discard: tile(R, 9), groups: MELD_GROUPS.slice(1) })?.message).toBe(
      "Gruplar ıstakanızdaki taşlarla eşleşmiyor.",
    );
    const withDiscard = [...MELD_GROUPS.slice(0, 3), [tile(R, 1), tile(R, 2), tile(R, 3), tile(R, 9)]];
    expect(rejection(s, 0, { type: "finish", discard: tile(R, 9), groups: withDiscard })?.code).toBe("ILLEGAL_ACTION");
    const duplicated = [...MELD_GROUPS.slice(0, 3), [tile(R, 1), tile(R, 2), tile(R, 2)]];
    expect(rejection(s, 0, { type: "finish", discard: tile(R, 9), groups: duplicated })?.code).toBe("ILLEGAL_ACTION");
    expect(rejection(s, 0, { type: "finish", discard: tile(B, 9), groups: MELD_GROUPS })?.message).toBe(
      "Bu taş ıstakanızda değil.",
    );
    const mixedPairs = [...PAIR_GROUPS.slice(0, 6), [tile(Y, 9), tile(B, 9)]];
    const pairState = finishState(PAIR_GROUPS.slice(0, 6).concat([[tile(Y, 9), tile(B, 9)]]), tile(R, 13));
    expect(rejection(pairState, 0, { type: "finish", discard: tile(R, 13), groups: mixedPairs })?.code).toBe(
      "ILLEGAL_ACTION",
    );
    const drawPhase = { ...s, phase: "draw" as const };
    expect(rejection(drawPhase, 0, { type: "finish", discard: tile(R, 9), groups: MELD_GROUPS })?.code).toBe(
      "ILLEGAL_ACTION",
    );
  });

  test("stock exhaustion voids the hand: no score change, redeal, dealer rotates", () => {
    const base = setup(9);
    const seat = base.turn;
    // The stock is empty (its tiles moved to a discard pile, keeping conservation) and the seat discards.
    const s: OkeyState = { ...base, stock: [], discards: [base.stock, [], [], []] };
    const next = act(s, seat, { type: "discard", tile: s.racks[seat]?.[0] });
    expect(next.lastHand).toEqual({ winner: null, how: "void", deltas: [0, 0, 0, 0], okeyDiscard: false });
    expect(next.points).toEqual(base.points);
    expect(next.handNumber).toBe(base.handNumber + 1);
    expect(next.dealer).toBe((base.dealer + 1) % 4);
    expect(next.phase).toBe("discard");
    assertConservation([[next.indicator], next.stock, ...next.racks]);
  });

  test("the game ends when a seat reaches 0; the highest points win, ties share", () => {
    const s = finishState(MELD_GROUPS, tile(R, 9), [8, 10, 2, 4]);
    const done = act(s, 0, { type: "finish", discard: tile(R, 9), groups: MELD_GROUPS });
    expect(done.phase).toBe("complete");
    expect(game.activeSeats(done)).toEqual([]);
    expect(game.outcome(done)).toEqual({ winnerSeats: [0, 1], scores: { 0: 8, 1: 8, 2: 0, 3: 2 } });
    expect(rejection(done, 0, { type: "draw", from: "stock" })?.code).toBe("INVALID_STATE");
    expect(game.projectForSpectator(done).turn).toBeNull();
    const single = act(finishState(MELD_GROUPS, tile(R, 9), [12, 2, 10, 10]), 0, {
      type: "finish",
      discard: tile(R, 9),
      groups: MELD_GROUPS,
    });
    expect(game.outcome(single)).toEqual({ winnerSeats: [0], scores: { 0: 12, 1: 0, 2: 8, 3: 8 } });
    expect(game.outcome(setup(1))).toBeNull();
  });
});

describe("okey: projections", () => {
  test("racks and stock never reach other seats or spectators", () => {
    const s = setup(11);
    const spectator = game.projectForSpectator(s);
    for (const key of ["rack", "racks", "stock"]) expect(findKeyPaths(spectator, key)).toEqual([]);
    for (let seat = 0; seat < 4; seat++) {
      const view = game.projectForPlayer(s, seat);
      expect(view.rack).toEqual(s.racks[seat] as number[]);
      expect(findKeyPaths(view, "racks")).toEqual([]);
      expect(findKeyPaths(view, "stock")).toEqual([]);
      expect(view.rackCounts).toEqual(s.racks.map((r) => r.length));
      expect(view.stockCount).toBe(s.stock.length);
    }
  });

  test("non-interference: permuting hidden tiles leaves other projections byte-identical", () => {
    for (let seed = 1; seed <= 30; seed++) {
      let s = setup(seed);
      s = act(s, s.turn, { type: "discard", tile: s.racks[s.turn]?.[0] });
      for (let seat = 0; seat < 4; seat++) {
        const permuted = permuteHidden(s, seat, seed * 7 + seat);
        expect(permuted.racks[(seat + 1) % 4]).not.toEqual(s.racks[(seat + 1) % 4] as number[]);
        expect(JSON.stringify(game.projectForPlayer(permuted, seat))).toBe(
          JSON.stringify(game.projectForPlayer(s, seat)),
        );
      }
      const all = permuteHidden(s, null, seed);
      expect(JSON.stringify(game.projectForSpectator(all))).toBe(JSON.stringify(game.projectForSpectator(s)));
    }
  });

  test("canTakeDiscard hint", () => {
    let s = setup(12);
    expect(game.projectForPlayer(s, s.turn).canTakeDiscard).toBe(false);
    const first = s.turn;
    s = act(s, first, { type: "discard", tile: s.racks[first]?.[0] });
    expect(game.projectForPlayer(s, s.turn).canTakeDiscard).toBe(true);
    expect(game.projectForPlayer(s, first).canTakeDiscard).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Playouts
// ---------------------------------------------------------------------------

type Action = Parameters<typeof game.apply>[2];

function checkInvariants(s: OkeyState): void {
  assertConservation([[s.indicator], s.stock, ...s.racks, ...s.discards]);
  if (s.phase === "complete") return;
  s.racks.forEach((rack, seat) => {
    const expected = seat === s.turn && s.phase === "discard" ? 15 : 14;
    if (rack.length !== expected) throw new Error(`seat ${seat} holds ${rack.length} tiles, expected ${expected}`);
  });
  if (s.points.some((p) => p <= 0)) throw new Error("game should have ended");
  assertJsonRoundTrip(s);
}

/** All legal non-finishing actions for the seat to act (finishes come from the solver). */
function legalActions(s: OkeyState): Action[] {
  const seat = s.turn;
  if (s.phase === "draw") {
    const out: Action[] = [{ type: "draw", from: "stock" }];
    if ((s.discards[previousSeat(seat)] ?? []).length > 0) out.push({ type: "draw", from: "discard" });
    return out;
  }
  return (s.racks[seat] ?? []).map((t) => ({ type: "discard", tile: t }));
}

describe("okey: playouts", () => {
  // Okey termination is NOT guaranteed (a void hand is re-dealt with no score change), so uniform random
  // playouts only check invariants up to a step cap.
  test("uniform random playouts keep every invariant (200 seeds)", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = new SeededRng(seed);
      let s = game.setup({ seats: SEATS, config: OkeyConfigSchema.parse({ startingPoints: 10 }), rng: r });
      for (let step = 0; step < 160 && s.phase !== "complete"; step++) {
        const options = legalActions(s);
        const action = options[r.int(options.length)] as Action;
        const check = game.validate(s, s.turn, action);
        if (!check.ok) throw new Error(`seed ${seed} step ${step}: ${check.message}`);
        s = game.apply(s, s.turn, action, { rng: r }).state;
        checkInvariants(s);
      }
    }
  });

  // Completion is proven by a directed strategy: finish when the solver finds a finish, take the discard
  // when it finishes or fits well, otherwise discard the least useful tile.
  test("a directed strategy completes games (startingPoints 10)", () => {
    const MAX_HANDS = 40;
    let gaveUp = 0;
    const seeds = 16;
    for (let seed = 1; seed <= seeds; seed++) {
      const r = new SeededRng(seed);
      let s = game.setup({ seats: SEATS, config: OkeyConfigSchema.parse({ startingPoints: 10 }), rng: r });
      while (s.phase !== "complete" && s.handNumber <= MAX_HANDS) {
        const seat = s.turn;
        const rack = s.racks[seat] as number[];
        let action: Action;
        if (s.phase === "draw") {
          const top = (s.discards[previousSeat(seat)] ?? []).at(-1);
          const take =
            top !== undefined &&
            (findOkeyFinish([...rack, top], s.okey) !== null || tileUsefulness(top, rack, s.okey) >= 4);
          action = { type: "draw", from: take ? "discard" : "stock" };
        } else {
          const finish = findOkeyFinish(rack, s.okey);
          action = finish
            ? { type: "finish", discard: finish.discard, groups: finish.groups }
            : { type: "discard", tile: leastUsefulTile(rack, s.okey) };
        }
        const check = game.validate(s, seat, action);
        if (!check.ok) throw new Error(`seed ${seed}: ${check.message}`);
        s = game.apply(s, seat, action, { rng: r }).state;
        checkInvariants(s);
      }
      if (s.phase !== "complete") {
        gaveUp++;
        continue;
      }
      const outcome = game.outcome(s);
      expect(outcome).not.toBeNull();
      const best = Math.max(...s.points);
      expect(outcome?.winnerSeats).toEqual(s.points.flatMap((p, i) => (p === best ? [i] : [])));
      expect(s.points.some((p) => p <= 0)).toBe(true);
    }
    // At most 10% of seeds may exhaust the hand budget.
    expect(gaveUp).toBeLessThanOrEqual(seeds / 10);
  }, 20_000);

  test("solver finds the hand-built finishes", () => {
    const melds = findOkeyFinish([...MELD_GROUPS.flat(), tile(R, 9)], OKEY);
    expect(melds?.discard).toBe(tile(R, 9));
    const pairs = findOkeyFinish([...PAIR_GROUPS.flat(), tile(R, 13)], OKEY);
    expect(pairs).not.toBeNull();
  });
});
