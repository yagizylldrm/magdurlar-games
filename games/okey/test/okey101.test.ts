import { describe, expect, test } from "bun:test";
import { assertJsonRoundTrip, findKeyPaths, SeededRng } from "@magdurlar/game-engine/testing";
import {
  analyzeMeld,
  extendMeld,
  isWild,
  meldValue,
  okeyFromIndicator,
  openingValue,
  previousSeat,
  TILE_COUNT,
  type TileFace,
  tileFace,
} from "@magdurlar/shared/games/okey";
import {
  Okey101ActionSchema,
  type Okey101Config,
  Okey101ConfigSchema,
  type Okey101State,
  okey101Game,
  shapeOf,
  type TableMeld,
} from "../src/index.ts";
import { assertConservation, B, K, PAIR_SEATS, permuteHidden, R, SEATS, tile, Y } from "./helpers.ts";

const game = okey101Game;
const INDICATOR = tile(K, 4);
const OKEY = okeyFromIndicator({ color: K, n: 4 });
const WILD = tile(K, 5);

function setup(seed: number, config: Record<string, unknown> = {}): Okey101State {
  const parsed = Okey101ConfigSchema.parse(config);
  return game.setup({ seats: parsed.pairs ? PAIR_SEATS : SEATS, config: parsed, rng: new SeededRng(seed) });
}

function run(id: number, owner: number, tiles: number[]): TableMeld {
  const shape = analyzeMeld(tiles, OKEY);
  if (!shape) throw new Error("bad meld in test");
  return { id, owner, kind: shape.kind, tiles: shape.tiles, start: shape.kind === "run" ? shape.start : null };
}

function handState(racks: number[][], overrides: Partial<Okey101State> = {}): Okey101State {
  const config: Okey101Config = { pairs: false, hands: 5 };
  return {
    variant: "okey-101",
    config,
    seatCount: 4,
    teams: [null, null, null, null],
    phase: "discard",
    dealer: 3,
    turn: 0,
    handNumber: 1,
    indicator: INDICATOR,
    okey: OKEY,
    stock: [tile(B, 1, 1), tile(B, 2, 1)],
    racks,
    discards: [[], [], [], []],
    table: [],
    nextMeldId: 10,
    opened: [null, null, null, null],
    openedThisTurn: false,
    scores: [0, 0, 0, 0],
    lastHand: null,
    lastPenalty: null,
    ...overrides,
  };
}

function act(state: Okey101State, seat: number, action: unknown, seed = 1): Okey101State {
  const parsed = Okey101ActionSchema.parse(action);
  const check = game.validate(state, seat, parsed);
  if (!check.ok) throw new Error(`rejected: ${check.message}`);
  return game.apply(structuredClone(state), seat, parsed, { rng: new SeededRng(seed) }).state;
}

function rejection(state: Okey101State, seat: number, action: unknown) {
  const check = game.validate(state, seat, Okey101ActionSchema.parse(action));
  return check.ok ? null : check;
}

const Y10_13 = [tile(Y, 10), tile(Y, 11), tile(Y, 12), tile(Y, 13)]; // 46
const R10_12 = [tile(R, 10), tile(R, 11), tile(R, 12)]; // 33
const SET13 = [tile(B, 13), tile(R, 13), tile(K, 13)]; // 39
const B11_13 = [tile(B, 11), tile(B, 12), tile(B, 13, 1)]; // 36
const FIVE_PAIRS = [
  [tile(Y, 1, 0), tile(Y, 1, 1)],
  [tile(Y, 2, 0), tile(Y, 2, 1)],
  [tile(B, 3, 0), tile(B, 3, 1)],
  [tile(B, 4, 0), tile(B, 4, 1)],
  [tile(R, 6, 0), tile(R, 6, 1)],
];
const OTHERS = [[tile(Y, 5, 1)], [tile(Y, 6, 1)], [tile(Y, 7, 1)]];

describe("101: config and setup", () => {
  test("config defaults and validation", () => {
    expect(Okey101ConfigSchema.parse(undefined)).toEqual({ pairs: false, hands: 5 });
    expect(Okey101ConfigSchema.parse({ pairs: true, hands: 1 })).toEqual({ pairs: true, hands: 1 });
    for (const bad of [{ hands: 2 }, { hands: 13 }, { pairs: "yes" }, { openThreshold: 90 }, { openThreshold: 101 }]) {
      expect(Okey101ConfigSchema.safeParse(bad).success).toBe(false);
    }
  });

  test("definition, teams and seats", () => {
    expect(game.id).toBe("okey-101");
    expect([game.minPlayers, game.maxPlayers]).toEqual([4, 4]);
    expect(game.meta).toBeUndefined();
    expect(game.assignTeams?.({ pairs: true, hands: 5 }, 4)).toEqual([0, 1, 0, 1]);
    expect(game.assignTeams?.({ pairs: false, hands: 5 }, 4)).toEqual([null, null, null, null]);
    expect(game.checkSeats?.({ pairs: false, hands: 5 }, 2)).toBeString();
  });

  test("deal: 22 tiles after the dealer, 21 for the others, conservation", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = setup(seed);
      const first = (s.dealer + 1) % 4;
      expect(s.turn).toBe(first);
      expect(s.phase).toBe("discard");
      expect(s.racks.map((r) => r.length)).toEqual([0, 1, 2, 3].map((seat) => (seat === first ? 22 : 21)));
      expect(s.stock.length).toBe(106 - 85 - 1);
      assertConservation([[s.indicator], s.stock, ...s.racks]);
    }
  });
});

describe("101: melds and opening", () => {
  test("meld values: okey counts as the tile it stands for; 1 after 13 counts 1", () => {
    expect(openingValue([Y10_13], OKEY)).toBe(46);
    expect(openingValue([[tile(Y, 11), tile(Y, 12), WILD]], OKEY)).toBe(36);
    expect(openingValue([[tile(Y, 12), tile(Y, 13), tile(Y, 1)]], OKEY)).toBe(26);
    expect(openingValue([[tile(Y, 9), WILD, tile(R, 9)]], OKEY)).toBe(27);
    expect(openingValue([[tile(Y, 1), tile(Y, 2)]], OKEY)).toBeNull();
  });

  test("wild tiles take the highest-valued shape (review findings 1 and 2)", () => {
    // Y11-12-13 + okey: 10-11-12-13 (46), not 11-12-13-1 (37).
    const run = analyzeMeld([tile(Y, 11), tile(Y, 12), tile(Y, 13), WILD], OKEY);
    expect(run?.kind === "run" ? run.start : null).toBe(10);
    expect(openingValue([[tile(Y, 11), tile(Y, 12), tile(Y, 13), WILD]], OKEY)).toBe(46);
    // Y1 + two okeys: the run 12-13-1 (26) beats a set of ones (3).
    const both = [tile(Y, 1), WILD, tile(K, 5, 1)];
    expect(analyzeMeld(both, OKEY)?.kind).toBe("run");
    expect(openingValue([both], OKEY)).toBe(26);
    // Y3 + two okeys: the run 3-4-5 (12) beats a set of threes (9).
    expect(openingValue([[tile(Y, 3), WILD, tile(K, 5, 1)]], OKEY)).toBe(12);
    // A tie keeps the set: Y12 + two okeys is a set of twelves (36) or the run 11-12-13 (36).
    const tie = analyzeMeld([tile(Y, 12), WILD, tile(K, 5, 1)], OKEY);
    expect(tie?.kind).toBe("set");
    expect(openingValue([[tile(Y, 12), WILD, tile(K, 5, 1)]], OKEY)).toBe(36);
    // The server accepts the 109-point opening from finding 1.
    const meld = [tile(Y, 11), tile(Y, 12), tile(Y, 13), WILD];
    const tens = [tile(B, 10), tile(R, 10, 1), tile(K, 10)];
    const s = handState([[...meld, ...R10_12, ...tens, tile(R, 2)], ...OTHERS]);
    expect(openingValue([meld, R10_12, tens], OKEY)).toBe(109);
    expect(act(s, 0, { type: "open", melds: [meld, R10_12, tens] }).opened[0]).toBe("melds");
  });

  test("an opening below 101 is rejected; 101 or more is accepted", () => {
    const rack = [...Y10_13, ...R10_12, ...SET13, tile(R, 2)];
    const low = handState([rack, ...OTHERS]);
    expect(rejection(low, 0, { type: "open", melds: [Y10_13, R10_12] })?.message).toContain("101");
    const opened = act(low, 0, { type: "open", melds: [Y10_13, R10_12, SET13] });
    expect(opened.opened[0]).toBe("melds");
    expect(opened.table.map((m) => m.kind)).toEqual(["run", "run", "set"]);
    expect(opened.racks[0]).toEqual([tile(R, 2)]);
    expect(opened.openedThisTurn).toBe(true);
  });

  test("pair opening needs at least 5 pairs and cannot be mixed with runs or sets", () => {
    const rack = [...FIVE_PAIRS.flat(), ...R10_12, tile(R, 2)];
    const s = handState([rack, ...OTHERS]);
    expect(rejection(s, 0, { type: "open", melds: FIVE_PAIRS.slice(0, 4) })?.message).toContain("5 çift");
    expect(rejection(s, 0, { type: "open", melds: [...FIVE_PAIRS, R10_12] })?.code).toBe("ILLEGAL_ACTION");
    expect(rejection(s, 0, { type: "open", melds: [...FIVE_PAIRS.slice(0, 4), [tile(R, 6), tile(Y, 9)]] })?.code).toBe(
      "ILLEGAL_ACTION",
    );
    const opened = act(s, 0, { type: "open", melds: FIVE_PAIRS });
    expect(opened.opened[0]).toBe("pairs");
    expect(opened.table.every((m) => m.kind === "pairs")).toBe(true);
    // A pairs opener may lay new pairs and runs; nobody may add to pairs.
    const more = act(opened, 0, { type: "layNew", melds: [R10_12] });
    expect(more.table.at(-1)?.kind).toBe("run");
    const pairId = opened.table[0]?.id as number;
    expect(rejection(opened, 0, { type: "layoff", tile: tile(R, 2), meldId: pairId })?.message).toBe(
      "Çiftlere taş işlenemez.",
    );
  });

  test("open/layNew bookkeeping: open twice, layNew before opening, keep a tile to discard", () => {
    const rack = [...Y10_13, ...R10_12, ...SET13];
    const s = handState([rack, ...OTHERS]);
    expect(rejection(s, 0, { type: "layNew", melds: [Y10_13] })?.code).toBe("ILLEGAL_ACTION");
    expect(rejection(s, 0, { type: "open", melds: [Y10_13, R10_12, SET13] })?.message).toContain("en az bir taş");
    const firstPair = FIVE_PAIRS[0] as number[];
    const withSpare = handState([[...rack, tile(R, 2), ...firstPair], ...OTHERS]);
    const opened = act(withSpare, 0, { type: "open", melds: [Y10_13, R10_12, SET13] });
    expect(rejection(opened, 0, { type: "open", melds: [firstPair] })?.code).toBe("ILLEGAL_ACTION");
    expect(rejection(opened, 0, { type: "layNew", melds: [firstPair] })?.message).toBe(
      "Seriyle açan oyuncu çift indiremez.",
    );
    expect(rejection(opened, 0, { type: "open", melds: [[tile(R, 2), tile(R, 2), tile(R, 2)]] })).not.toBeNull();
  });

  test("tiles that are not in the rack cannot be laid", () => {
    const s = handState([[...Y10_13, ...R10_12, tile(R, 2)], ...OTHERS]);
    expect(rejection(s, 0, { type: "open", melds: [Y10_13, R10_12, SET13] })?.code).toBe("ILLEGAL_ACTION");
  });
});

describe("101: taking the previous discard", () => {
  test("taking it is only possible together with using it", () => {
    // Seat 3 (left of seat 0) discarded R13; seat 0 is in its draw phase.
    const rack = [...Y10_13, ...R10_12, tile(B, 13), tile(K, 13), tile(R, 2)];
    const s = handState([rack, ...OTHERS], { phase: "draw", discards: [[], [], [], [tile(R, 13)]] });
    expect(Okey101ActionSchema.safeParse({ type: "draw", from: "discard" }).success).toBe(false);
    expect(Okey101ActionSchema.safeParse({ type: "take" }).success).toBe(false);
    expect(
      rejection(s, 0, { type: "takeAndOpen", melds: [Y10_13, R10_12, [tile(B, 13), tile(K, 13), WILD]] }),
    ).not.toBeNull();
    expect(rejection(s, 0, { type: "takeAndOpen", melds: [Y10_13, R10_12] })?.message).toContain("kullanmalısınız");
    const opened = act(s, 0, { type: "takeAndOpen", melds: [Y10_13, R10_12, SET13] });
    expect(opened.opened[0]).toBe("melds");
    expect(opened.discards[3]).toEqual([]);
    expect(opened.phase).toBe("discard");
    expect(opened.racks[0]).toEqual([tile(R, 2)]);
    // Not in the draw phase any more: no second take.
    expect(rejection(opened, 0, { type: "takeAndLayoff", meldId: 10 })?.code).toBe("ILLEGAL_ACTION");
  });

  test("takeAndLayoff needs an opened seat and a fitting meld", () => {
    const table = [run(1, 2, [tile(Y, 3), tile(Y, 4), tile(Y, 5)])];
    const base = { phase: "draw" as const, table, discards: [[], [], [], [tile(Y, 6)]] };
    const unopened = handState([[tile(R, 2), tile(R, 3)], ...OTHERS], base);
    expect(rejection(unopened, 0, { type: "takeAndLayoff", meldId: 1 })?.message).toContain("önce açmalısınız");
    const opened = handState([[tile(R, 2), tile(R, 3)], ...OTHERS], {
      ...base,
      opened: ["melds", null, "melds", null],
    });
    const next = act(opened, 0, { type: "takeAndLayoff", meldId: 1 });
    expect(next.table[0]?.tiles).toEqual([tile(Y, 3), tile(Y, 4), tile(Y, 5), tile(Y, 6)]);
    expect(next.racks[0]).toEqual([tile(R, 2), tile(R, 3)]);
    const wrong = { ...opened, discards: [[], [], [], [tile(B, 6)]] };
    expect(rejection(wrong, 0, { type: "takeAndLayoff", meldId: 1 })?.message).toBe("Bu taş bu pere uymuyor.");
    const empty = { ...opened, discards: [[], [], [], []] };
    expect(rejection(empty, 0, { type: "takeAndLayoff", meldId: 1 })?.message).toBe("Alınacak atılmış taş yok.");
  });
});

describe("101: lay-off (işleme)", () => {
  const table = [
    run(1, 1, [tile(Y, 3), tile(Y, 4), tile(Y, 5)]),
    run(2, 1, [tile(B, 7), tile(R, 7), tile(K, 7)]),
    { id: 3, owner: 2, kind: "pairs" as const, tiles: [tile(R, 9, 0), tile(R, 9, 1)], start: null },
    run(4, 1, [tile(R, 11), tile(R, 12), tile(R, 13)]),
  ];
  const rack = [tile(Y, 2), tile(Y, 6), tile(Y, 7), tile(B, 6), tile(Y, 7, 1), WILD, tile(R, 1), tile(Y, 9)];
  const s = handState([rack, ...OTHERS], { table, opened: ["melds", "melds", "pairs", null] });

  test("runs extend at both ends; sets take a missing colour; pairs never", () => {
    expect(act(s, 0, { type: "layoff", tile: tile(Y, 2), meldId: 1 }).table[0]?.tiles[0]).toBe(tile(Y, 2));
    expect(act(s, 0, { type: "layoff", tile: tile(Y, 6), meldId: 1 }).table[0]?.tiles.at(-1)).toBe(tile(Y, 6));
    expect(rejection(s, 0, { type: "layoff", tile: tile(Y, 7), meldId: 1 })?.message).toBe("Bu taş bu pere uymuyor.");
    expect(rejection(s, 0, { type: "layoff", tile: tile(B, 6), meldId: 1 })?.code).toBe("ILLEGAL_ACTION");
    expect(act(s, 0, { type: "layoff", tile: tile(Y, 7), meldId: 2 }).table[1]?.tiles).toHaveLength(4);
    const four = act(s, 0, { type: "layoff", tile: tile(Y, 7), meldId: 2 });
    expect(rejection(four, 0, { type: "layoff", tile: tile(Y, 7, 1), meldId: 2 })?.code).toBe("ILLEGAL_ACTION");
    expect(rejection(s, 0, { type: "layoff", tile: tile(Y, 9), meldId: 3 })?.message).toBe("Çiftlere taş işlenemez.");
    expect(act(s, 0, { type: "layoff", tile: tile(R, 1), meldId: 4 }).table[3]?.tiles.at(-1)).toBe(tile(R, 1));
    expect(act(s, 0, { type: "layoff", tile: WILD, meldId: 1 }).table[0]?.tiles.at(-1)).toBe(WILD);
    expect(rejection(s, 0, { type: "layoff", tile: tile(Y, 2), meldId: 99 })?.message).toBe(
      "Masada böyle bir per yok.",
    );
    const notOpened = { ...s, opened: [null, "melds", "pairs", null] as Okey101State["opened"] };
    expect(rejection(notOpened, 0, { type: "layoff", tile: tile(Y, 2), meldId: 1 })?.message).toContain(
      "önce açmalısınız",
    );
  });

  test("13-1-2 cannot be formed by laying off a 2 after 12-13-1", () => {
    const shape = analyzeMeld([tile(Y, 12), tile(Y, 13), tile(Y, 1)], OKEY);
    if (!shape) throw new Error("expected a run");
    expect(extendMeld(shape, tile(Y, 2), OKEY)).toBeNull();
    expect(meldValue(extendMeld(shape, tile(Y, 11), OKEY) ?? shape)).toBe(37);
  });
});

describe("101: penalties", () => {
  const table = [run(1, 1, [tile(Y, 3), tile(Y, 4), tile(Y, 5)])];

  test("işlek: an opened player discarding a playable tile scores +101", () => {
    const s = handState([[tile(Y, 6), tile(R, 9), tile(B, 2)], ...OTHERS], {
      table,
      opened: ["melds", "melds", null, null],
    });
    const islek = act(s, 0, { type: "discard", tile: tile(Y, 6) });
    expect(islek.scores).toEqual([101, 0, 0, 0]);
    expect(islek.lastPenalty).toEqual({ seat: 0, reason: "islek", hand: 1 });
    expect(act(s, 0, { type: "discard", tile: tile(R, 9) }).scores).toEqual([0, 0, 0, 0]);
    const unopened = { ...s, opened: [null, "melds", null, null] as Okey101State["opened"] };
    expect(act(unopened, 0, { type: "discard", tile: tile(Y, 6) }).scores).toEqual([0, 0, 0, 0]);
  });

  test("discarding an okey without finishing scores +101 (once)", () => {
    const s = handState([[WILD, tile(R, 9)], ...OTHERS], { table, opened: ["melds", "melds", null, null] });
    const next = act(s, 0, { type: "discard", tile: WILD });
    expect(next.scores).toEqual([101, 0, 0, 0]);
    expect(next.lastPenalty?.reason).toBe("okey");
    const unopened = handState([[WILD, tile(R, 9)], ...OTHERS]);
    expect(act(unopened, 0, { type: "discard", tile: WILD }).scores).toEqual([101, 0, 0, 0]);
  });
});

describe("101: end of hand scoring", () => {
  const table = [run(1, 1, [tile(Y, 3), tile(Y, 4), tile(Y, 5)])];
  // Seat 1 never opened; seat 2 opened with melds; seat 3 opened with pairs.
  const others = [[tile(B, 9), tile(B, 10)], [tile(Y, 1), tile(Y, 2), WILD], [tile(Y, 8, 1)]];
  const opened: Okey101State["opened"] = ["melds", null, "melds", "pairs"];

  test("finisher -101, unopened +202, opened hand sums (okey 101, pairs doubled)", () => {
    const s = handState([[tile(Y, 6), tile(R, 9)], ...others], { table, opened });
    const next = act(s, 0, { type: "finish", layoffs: [{ tile: tile(Y, 6), meldId: 1 }], discard: tile(R, 9) });
    expect(next.lastHand).toEqual({ winner: 0, how: "melds", deltas: [-101, 202, 104, 16], okeyDiscard: false });
    expect(next.scores).toEqual([-101, 202, 104, 16]);
    expect(next.handNumber).toBe(2);
    expect(next.opened).toEqual([null, null, null, null]);
  });

  test("discarding the last tile finishes too", () => {
    const s = handState([[tile(R, 9)], ...others], { table, opened });
    expect(act(s, 0, { type: "discard", tile: tile(R, 9) }).lastHand?.deltas).toEqual([-101, 202, 104, 16]);
  });

  test("an okey as the final discard doubles every result", () => {
    const s = handState([[WILD], ...others.map((r) => r.filter((t) => t !== WILD))], { table, opened });
    const next = act(s, 0, { type: "discard", tile: WILD });
    expect(next.lastHand).toEqual({ winner: 0, how: "melds", deltas: [-202, 404, 6, 32], okeyDiscard: true });
  });

  test("elden bitme (opening and finishing in one turn) doubles again and stacks", () => {
    const rack = [...Y10_13, ...R10_12, ...B11_13];
    const unopened: Okey101State["opened"] = [null, null, "melds", "pairs"];
    const plain = handState([[...rack, tile(R, 2)], ...others], { opened: unopened });
    const elden = act(plain, 0, { type: "finish", melds: [Y10_13, R10_12, B11_13], discard: tile(R, 2) });
    expect(elden.lastHand?.deltas).toEqual([-202, 404, 208, 32]);
    const stackedOthers = others.map((r) => r.filter((t) => t !== WILD));
    const withOkey = handState([[...rack, WILD], ...stackedOthers], { opened: unopened });
    const stacked = act(withOkey, 0, { type: "finish", melds: [Y10_13, R10_12, B11_13], discard: WILD });
    expect(stacked.lastHand?.deltas).toEqual([-404, 808, 12, 64]);
    // Opening earlier in the same turn with `open` is still elden.
    const twoStep = act(plain, 0, { type: "open", melds: [Y10_13, R10_12, B11_13] });
    expect(act(twoStep, 0, { type: "finish", discard: tile(R, 2) }).lastHand?.deltas).toEqual([-202, 404, 208, 32]);
    // Opening in an earlier turn is not.
    const earlier = { ...twoStep, openedThisTurn: false };
    expect(act(earlier, 0, { type: "discard", tile: tile(R, 2) }).lastHand?.deltas).toEqual([-101, 202, 104, 16]);
  });

  test("finishing requires laying everything and having opened", () => {
    const s = handState([[tile(Y, 6), tile(R, 9), tile(B, 2)], ...others], { table, opened });
    expect(
      rejection(s, 0, { type: "finish", layoffs: [{ tile: tile(Y, 6), meldId: 1 }], discard: tile(R, 9) })?.message,
    ).toContain("bütün taşları");
    const unopened = handState([[tile(Y, 6), tile(R, 9)], ...others], { table });
    expect(
      rejection(unopened, 0, { type: "finish", layoffs: [{ tile: tile(Y, 6), meldId: 1 }], discard: tile(R, 9) }),
    ).not.toBeNull();
    expect(rejection(unopened, 0, { type: "finish", discard: tile(R, 9) })?.code).toBe("ILLEGAL_ACTION");
  });

  test("stock exhaustion: nobody gets -101, everyone else scores as above", () => {
    const s = handState([[tile(R, 9), tile(B, 1)], ...others], { table, opened, stock: [] });
    const next = act(s, 0, { type: "discard", tile: tile(R, 9) });
    expect(next.lastHand).toEqual({ winner: null, how: "void", deltas: [1, 202, 104, 16], okeyDiscard: false });
    expect(next.handNumber).toBe(2);
  });

  test("after the last hand the lowest total wins", () => {
    const s = handState([[tile(R, 9)], ...others], {
      table,
      opened,
      config: { pairs: false, hands: 1 },
      scores: [300, 0, 0, 0],
    });
    const done = act(s, 0, { type: "discard", tile: tile(R, 9) });
    expect(done.phase).toBe("complete");
    expect(game.activeSeats(done)).toEqual([]);
    expect(game.outcome(done)).toEqual({ winnerSeats: [3], scores: { 0: 199, 1: 202, 2: 104, 3: 16 } });
    expect(rejection(done, 0, { type: "draw" })?.code).toBe("INVALID_STATE");
  });

  test("pairs mode: team totals decide and the outcome carries teamScores", () => {
    const s = handState([[tile(R, 9)], ...others], {
      table,
      opened,
      config: { pairs: true, hands: 1 },
      teams: [0, 1, 0, 1],
    });
    const done = act(s, 0, { type: "discard", tile: tile(R, 9) });
    expect(game.outcome(done)).toEqual({
      winnerSeats: [0, 2],
      scores: { 0: -101, 1: 202, 2: 104, 3: 16 },
      teamScores: { 0: 3, 1: 218 },
    });
    expect(game.projectForSpectator(done).teamScores).toEqual({ 0: 3, 1: 218 });
  });
});

describe("101: projections", () => {
  test("racks and stock never reach other seats or spectators", () => {
    const s = setup(21, { pairs: true });
    const spectator = game.projectForSpectator(s);
    for (const key of ["rack", "racks", "stock"]) expect(findKeyPaths(spectator, key)).toEqual([]);
    for (let seat = 0; seat < 4; seat++) {
      const view = game.projectForPlayer(s, seat);
      expect(view.rack).toEqual(s.racks[seat] as number[]);
      expect(findKeyPaths(view, "racks")).toEqual([]);
      expect(findKeyPaths(view, "stock")).toEqual([]);
    }
  });

  test("non-interference: permuting hidden tiles leaves other projections byte-identical", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = setup(seed, { pairs: seed % 2 === 0 });
      for (let seat = 0; seat < 4; seat++) {
        const permuted = permuteHidden(s, seat, seed * 11 + seat);
        expect(JSON.stringify(game.projectForPlayer(permuted, seat))).toBe(
          JSON.stringify(game.projectForPlayer(s, seat)),
        );
      }
      const all = permuteHidden(s, null, seed);
      expect(JSON.stringify(game.projectForSpectator(all))).toBe(JSON.stringify(game.projectForSpectator(s)));
    }
  });
});

// ---------------------------------------------------------------------------
// Playouts
// ---------------------------------------------------------------------------

type Action = Parameters<typeof game.apply>[2];

/** Greedy runs and sets without wild tiles or false jokers (enough to exercise openings in playouts). */
function greedyMelds(rack: readonly number[], okey: TileFace): number[][] {
  const left = rack.filter((t) => !isWild(t, okey) && tileFace(t) !== null);
  const take = (color: number, n: number): number | undefined => {
    const index = left.findIndex((t) => tileFace(t)?.color === color && tileFace(t)?.n === n);
    return index < 0 ? undefined : (left.splice(index, 1)[0] as number);
  };
  const melds: number[][] = [];
  for (let color = 0; color < 4; color++) {
    let current: number[] = [];
    const flush = () => {
      if (current.length >= 3) melds.push(current);
      else left.push(...current);
      current = [];
    };
    for (let n = 1; n <= 14; n++) {
      const found = take(color, n === 14 ? 1 : n);
      if (found === undefined) flush();
      else current.push(found);
    }
    flush();
  }
  for (let n = 1; n <= 13; n++) {
    const set: number[] = [];
    for (let color = 0; color < 4; color++) {
      const found = take(color, n);
      if (found !== undefined) set.push(found);
    }
    if (set.length >= 3) melds.push(set);
    else left.push(...set);
  }
  return melds.filter((m) => analyzeMeld(m, okey) !== null);
}

function checkInvariants(s: Okey101State): void {
  assertConservation([[s.indicator], s.stock, ...s.racks, ...s.discards, ...s.table.map((m) => m.tiles)]);
  for (const meld of s.table) {
    if (meld.kind === "pairs") continue;
    if (!shapeOf(meld, s.okey)) throw new Error(`invalid table meld ${JSON.stringify(meld)}`);
  }
  if (s.phase !== "complete" && s.racks.some((r, seat) => r.length === 0 && seat !== s.turn)) {
    throw new Error("an empty rack outside the finishing turn");
  }
  assertJsonRoundTrip(s);
}

/** One legal action, chosen with the seeded rng: open/lay when possible, lay off sometimes, then discard. */
function chooseAction(s: Okey101State, r: SeededRng): Action {
  const seat = s.turn;
  const rack = s.racks[seat] as number[];
  if (s.phase === "draw") return { type: "draw" };
  if (s.opened[seat] === null) {
    const melds = greedyMelds(rack, s.okey);
    const total = openingValue(melds, s.okey) ?? 0;
    if (melds.length > 0 && total >= 101 && melds.flat().length < rack.length && r.int(2) === 0)
      return { type: "open", melds };
  } else if (rack.length > 1) {
    const melds = greedyMelds(rack, s.okey);
    if (melds.length > 0 && melds.flat().length < rack.length) return { type: "layNew", melds };
    for (const t of rack) {
      const target = s.table.find((m) => {
        const shape = shapeOf(m, s.okey);
        return shape !== null && extendMeld(shape, t, s.okey) !== null;
      });
      if (target && r.int(3) > 0) return { type: "layoff", tile: t, meldId: target.id };
    }
  }
  return { type: "discard", tile: rack[r.int(rack.length)] as number };
}

describe("101: playouts", () => {
  // 101 terminates: each turn either draws from the finite stock (20 tiles per hand) or, after taking a
  // discard, lays at least that tile, so racks shrink; every hand ends by a finish or stock exhaustion, and
  // the game has a fixed number of hands. Exceeding the step cap is therefore a failure.
  test("seeded playouts finish in both modes and keep every invariant (240 seeds)", () => {
    let opened = 0;
    for (let seed = 1; seed <= 240; seed++) {
      const r = new SeededRng(seed);
      const config = Okey101ConfigSchema.parse({ pairs: seed % 2 === 0, hands: seed % 3 === 0 ? 3 : 1 });
      let s = game.setup({ seats: config.pairs ? PAIR_SEATS : SEATS, config, rng: r });
      let steps = 0;
      while (s.phase !== "complete") {
        if (++steps > 2_000) throw new Error(`seed ${seed}: did not terminate`);
        const action = chooseAction(s, r);
        const check = game.validate(s, s.turn, action);
        if (!check.ok) throw new Error(`seed ${seed} step ${steps}: ${check.message} ${JSON.stringify(action)}`);
        s = game.apply(s, s.turn, action, { rng: r }).state;
        if (action.type === "open") opened++;
        checkInvariants(s);
      }
      const outcome = game.outcome(s);
      expect(outcome).not.toBeNull();
      if (config.pairs) expect(outcome?.teamScores).toBeDefined();
      else expect(outcome?.teamScores).toBeUndefined();
    }
    expect(opened).toBeGreaterThan(0);
  });

  test("previousSeat wiring: seat s takes from seat s-1", () => {
    expect(previousSeat(0)).toBe(3);
    expect(previousSeat(2)).toBe(1);
    expect(TILE_COUNT).toBe(106);
  });
});
