import { describe, expect, test } from "bun:test";
import { buildSeats, type Rng, SeededRng } from "@magdurlar/game-engine";
import { assertJsonRoundTrip } from "@magdurlar/game-engine/testing";
import type { TavlaPoint, TavlaStep, TavlaView } from "@magdurlar/shared/games/tavla";
import {
  checkerTotal,
  initialPoints,
  legalSteps,
  type TavlaAction,
  TavlaActionSchema,
  type TavlaConfig,
  TavlaConfigSchema,
  type TavlaState,
  tavlaGame,
} from "../src/index.ts";

const game = tavlaGame;

function setup(config: Partial<TavlaConfig> = {}, seed = 1) {
  const cfg = TavlaConfigSchema.parse(config);
  const seats = buildSeats(game as never, cfg, [0, 1]);
  const rng = new SeededRng(seed);
  return { state: game.setup({ seats, config: cfg, rng }), rng };
}

/** Builds a mid-turn state from a sparse placement: point → [owner, count]. */
function position(placement: Record<number, [number, number]>, extra: Partial<TavlaState> = {}): TavlaState {
  const points: TavlaPoint[] = Array.from({ length: 24 }, () => ({ owner: null, count: 0 }));
  for (const [point, [owner, count]] of Object.entries(placement)) points[Number(point) - 1] = { owner, count };
  const base: TavlaState = {
    config: TavlaConfigSchema.parse({}),
    points,
    bar: [0, 0],
    off: [0, 0],
    phase: "move",
    turn: 0,
    dice: [],
    lastRoll: null,
    openingRolls: [3, 1],
    score: [0, 0],
    gameNumber: 1,
    lastGame: null,
    resignedBy: null,
  };
  const state = { ...base, ...extra };
  // Off-board checkers make up the rest so every crafted position conserves 15 per side.
  for (const seat of [0, 1]) {
    const onBoard = checkerTotal({ ...state, off: [0, 0] }, seat);
    if (extra.off === undefined) state.off[seat] = 15 - onBoard;
  }
  return state;
}

/** A deterministic RNG whose `int` returns the queued values (for scripted dice). */
class ScriptedRng implements Rng {
  readonly kind = "seeded" as const;
  constructor(private readonly values: number[]) {}
  int(_max: number): number {
    const v = this.values.shift();
    if (v === undefined) throw new Error("scripted rng exhausted");
    return v;
  }
  shuffle<T>(items: readonly T[]): T[] {
    return [...items];
  }
}

/** Dice faces → rng.int(6) results. */
const dice = (...faces: number[]) => new ScriptedRng(faces.map((f) => f - 1));

function act(state: TavlaState, seat: number, action: TavlaAction, rng: Rng = new SeededRng(1)) {
  const check = game.validate(state, seat, action);
  if (!check.ok) throw new Error(`rejected: ${check.message}`);
  return game.apply(structuredClone(state), seat, action, { rng });
}

const move = (from: number | "bar", to: number | "off", die: number): TavlaAction => ({ type: "move", from, to, die });

function stepKeys(steps: TavlaStep[]): string[] {
  return steps.map((s) => `${s.from}>${s.to}/${s.die}`).sort();
}

function checkInvariants(state: TavlaState): void {
  expect(checkerTotal(state, 0)).toBe(15);
  expect(checkerTotal(state, 1)).toBe(15);
  for (const pt of state.points) {
    expect(pt.count).toBeGreaterThanOrEqual(0);
    expect(pt.owner === null).toBe(pt.count === 0);
  }
  expect(state.dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)).toBe(true);
  if (state.phase === "move") {
    expect(state.dice.length).toBeGreaterThan(0);
    expect(legalSteps(state, state.turn, state.dice).length).toBeGreaterThan(0);
  } else expect(state.dice).toEqual([]);
  assertJsonRoundTrip(state);
}

/** All accepted actions for `seat` that are not resignation. */
function legalActions(state: TavlaState, seat: number): TavlaAction[] {
  const candidates: TavlaAction[] = [{ type: "roll" }];
  if (state.phase === "move" && seat === state.turn) {
    for (const s of legalSteps(state, seat, state.dice)) candidates.push({ type: "move", ...s });
  }
  return candidates.filter((a) => game.validate(state, seat, a).ok);
}

function actor(state: TavlaState): number {
  if (state.phase === "opening") {
    const [a, b] = state.openingRolls;
    if (a !== null && b === null) return 1;
    return 0;
  }
  return state.turn;
}

describe("setup and config", () => {
  test("defaults and standard position", () => {
    const { state } = setup();
    expect(state.config.matchPoints).toBe(5);
    expect(state.phase).toBe("opening");
    expect(state.points[23]).toEqual({ owner: 0, count: 2 });
    expect(state.points[12]).toEqual({ owner: 0, count: 5 });
    expect(state.points[7]).toEqual({ owner: 0, count: 3 });
    expect(state.points[5]).toEqual({ owner: 0, count: 5 });
    expect(state.points[0]).toEqual({ owner: 1, count: 2 });
    expect(state.points[11]).toEqual({ owner: 1, count: 5 });
    expect(state.points[16]).toEqual({ owner: 1, count: 3 });
    expect(state.points[18]).toEqual({ owner: 1, count: 5 });
    checkInvariants(state);
    expect(state.openingRolls).toEqual([null, null]);
    expect(game.activeSeats(state)).toEqual([0, 1]);
  });

  test("config parsing accepts {} and 1/3/5/7 only, strictly", () => {
    expect(TavlaConfigSchema.parse(undefined)).toEqual({ matchPoints: 5 });
    expect(TavlaConfigSchema.parse({})).toEqual({ matchPoints: 5 });
    for (const m of [1, 3, 5, 7] as const) expect(TavlaConfigSchema.parse({ matchPoints: m }).matchPoints).toBe(m);
    for (const bad of [
      { matchPoints: 2 },
      { matchPoints: 0 },
      { matchPoints: "5" },
      { cube: true },
      { matchPoints: 9 },
    ])
      expect(TavlaConfigSchema.safeParse(bad).success).toBe(false);
  });

  test("action schema is strict", () => {
    expect(TavlaActionSchema.safeParse({ type: "roll" }).success).toBe(true);
    expect(TavlaActionSchema.safeParse({ type: "move", from: "bar", to: 20, die: 5 }).success).toBe(true);
    expect(TavlaActionSchema.safeParse({ type: "move", from: 6, to: "off", die: 6 }).success).toBe(true);
    for (const bad of [
      { type: "roll", seat: 1 },
      { type: "move", from: 0, to: 3, die: 3 },
      { type: "move", from: 25, to: 3, die: 3 },
      { type: "move", from: 6, to: 3, die: 7 },
      { type: "move", from: 6, to: 3, die: 0 },
      { type: "move", from: 6, to: 3, die: 2.5 },
      { type: "move", from: "off", to: 3, die: 3 },
      { type: "move", from: 6, to: "bar", die: 3 },
      { type: "move", from: 6, die: 3 },
      { type: "double" },
    ])
      expect(TavlaActionSchema.safeParse(bad).success).toBe(false);
  });
});

describe("opening roll", () => {
  test("the higher single die starts and then rolls both dice", () => {
    const { state } = setup();
    let s = act(state, 1, { type: "roll" }, dice(2)).state;
    expect(s.openingRolls).toEqual([null, 2]);
    expect(game.validate(s, 1, { type: "roll" })).toMatchObject({ ok: false, code: "NOT_YOUR_TURN" });
    expect(game.validate(s, 0, move(13, 10, 3)).ok).toBe(false);
    s = act(s, 0, { type: "roll" }, dice(5)).state;
    expect(s.phase).toBe("roll");
    expect(s.turn).toBe(0);
    expect(s.dice).toEqual([]);
    expect(game.validate(s, 1, { type: "roll" })).toMatchObject({ ok: false, code: "NOT_YOUR_TURN" });
    s = act(s, 0, { type: "roll" }, dice(6, 1)).state;
    expect(s.phase).toBe("move");
    expect(s.dice).toEqual([6, 1]);
    expect(s.lastRoll).toEqual({ seat: 0, dice: [6, 1], blocked: false });
  });

  test("ties re-roll and the tie stays visible until the next roll", () => {
    const { state } = setup();
    let s = act(state, 0, { type: "roll" }, dice(4)).state;
    const tie = act(s, 1, { type: "roll" }, dice(4));
    s = tie.state;
    expect(tie.events.map((e) => e.type)).toContain("opening_tie");
    expect(s.phase).toBe("opening");
    expect(s.openingRolls).toEqual([4, 4]);
    // Either player may roll again; the other's value is cleared.
    s = act(s, 1, { type: "roll" }, dice(2)).state;
    expect(s.openingRolls).toEqual([null, 2]);
    s = act(s, 0, { type: "roll" }, dice(1)).state;
    expect(s.phase).toBe("roll");
    expect(s.turn).toBe(1);
  });
});

describe("movement", () => {
  test("legal steps from the start with 6-1", () => {
    const s = position(
      Object.fromEntries(initialPoints().flatMap((p, i) => (p.owner === null ? [] : [[i + 1, [p.owner, p.count]]]))),
      {
        dice: [6, 1],
        off: [0, 0],
      },
    );
    const keys = stepKeys(legalSteps(s, 0, s.dice));
    expect(keys).toContain("13>7/6");
    expect(keys).toContain("8>7/1");
    expect(keys).toContain("24>18/6");
    // Bearing off is not allowed from the starting position.
    expect(game.validate(s, 0, move(6, "off", 6))).toMatchObject({ ok: false, code: "ILLEGAL_ACTION" });
  });

  test("moving onto a blocked point is rejected", () => {
    const s = position({ 10: [0, 1], 7: [1, 2], 4: [1, 2] }, { dice: [3, 6] });
    expect(game.validate(s, 0, move(10, 7, 3))).toMatchObject({
      ok: false,
      code: "ILLEGAL_ACTION",
      message: "Bu hane rakip tarafından kapatılmış.",
    });
    expect(game.validate(s, 0, move(10, 4, 6)).ok).toBe(false);
    expect(legalSteps(s, 0, s.dice)).toEqual([]);
  });

  test("a wrong destination, an unrolled die or another player's checker is rejected", () => {
    const s = position({ 13: [0, 2], 20: [1, 2] }, { dice: [3, 5] });
    expect(game.validate(s, 0, move(13, 9, 3)).ok).toBe(false);
    expect(game.validate(s, 0, move(13, 9, 4)).ok).toBe(false);
    expect(game.validate(s, 0, move(20, 17, 3)).ok).toBe(false);
    expect(game.validate(s, 0, move(12, 9, 3)).ok).toBe(false);
    expect(game.validate(s, 1, move(20, 23, 3))).toMatchObject({ ok: false, code: "NOT_YOUR_TURN" });
    expect(game.validate(s, 0, { type: "roll" })).toMatchObject({ ok: false, code: "ILLEGAL_ACTION" });
  });

  test("a hit sends the blot to the bar; entering from the bar comes first", () => {
    let s = position({ 13: [0, 2], 10: [1, 1], 20: [1, 2] }, { dice: [3, 5] });
    const r = act(s, 0, move(13, 10, 3));
    s = r.state;
    expect(s.bar).toEqual([0, 1]);
    expect(s.points[9]).toEqual({ owner: 0, count: 1 });
    expect(r.events.find((e) => e.type === "moved")?.payload.hit).toBe(true);
    checkInvariants(s);
    // Black must enter before anything else: from the bar with a 2 enters on point 2.
    s = { ...s, phase: "move", turn: 1, dice: [2, 4] };
    expect(game.validate(s, 1, move(20, 22, 2))).toMatchObject({
      ok: false,
      message: "Önce kırık pulunuzu oyuna sokmalısınız.",
    });
    expect(stepKeys(legalSteps(s, 1, s.dice))).toEqual(["bar>2/2", "bar>4/4"]);
    s = act(s, 1, move("bar", 4, 4)).state;
    expect(s.bar).toEqual([0, 0]);
    expect(s.points[3]).toEqual({ owner: 1, count: 1 });
  });

  test("white enters on 25 - die; a closed entry point blocks the entry", () => {
    const s = position({ 19: [1, 2], 22: [1, 2], 3: [0, 1] }, { bar: [1, 0], dice: [6, 3] });
    expect(stepKeys(legalSteps(s, 0, s.dice))).toEqual([]);
    const open = position({ 19: [1, 2], 3: [0, 1] }, { bar: [1, 0], dice: [6, 3] });
    // 6 → point 19 blocked; 3 → point 22 open, then the second die is played.
    expect(stepKeys(legalSteps(open, 0, open.dice))).toEqual(["bar>22/3"]);
  });

  test("maximum dice usage: a step that strands the other die is refused", () => {
    // White 13 and 8, black blocks 11 and 5, dice 6-2.
    // 13→7 then 8→6 and 8→6 then 13→7 use both dice; 8→2 (6) strands the 2 (13→11 blocked, no bear-off).
    const s = position({ 13: [0, 1], 8: [0, 1], 11: [1, 2], 5: [1, 2] }, { dice: [6, 2] });
    expect(stepKeys(legalSteps(s, 0, s.dice))).toEqual(["13>7/6", "8>6/2"]);
    expect(game.validate(s, 0, move(8, 2, 6))).toMatchObject({ ok: false, code: "ILLEGAL_ACTION" });
    // Only one order uses both dice: 12→10 is blocked, so the 6 must be played first (12→6→4).
    const w = position({ 12: [0, 1], 10: [1, 2] }, { dice: [6, 2] });
    expect(stepKeys(legalSteps(w, 0, w.dice))).toEqual(["12>6/6"]);
    // Both orders work: both first steps are legal.
    const v = position({ 12: [0, 1], 2: [1, 2], 20: [1, 2] }, { dice: [6, 2] });
    expect(stepKeys(legalSteps(v, 0, v.dice))).toEqual(["12>10/2", "12>6/6"]);
  });

  test("higher-die rule: when only one die can be used, the larger must be if possible", () => {
    // White 12 alone, black blocks 4, dice 6-2: 12→6 or 12→10, and the second die always lands on 4.
    const u = position({ 12: [0, 1], 4: [1, 2] }, { dice: [6, 2] });
    expect(stepKeys(legalSteps(u, 0, u.dice))).toEqual(["12>6/6"]);
    expect(game.validate(u, 0, move(12, 10, 2))).toMatchObject({ ok: false, code: "ILLEGAL_ACTION" });
    // Only the smaller die is playable at all (20→15 blocked): then the smaller die must be played.
    const small = position({ 20: [0, 1], 15: [1, 2], 12: [1, 2] }, { dice: [5, 3] });
    expect(stepKeys(legalSteps(small, 0, small.dice))).toEqual(["20>17/3"]);
    // Neither die can be played.
    const none = position({ 20: [0, 1], 15: [1, 2], 17: [1, 2] }, { dice: [5, 3] });
    expect(legalSteps(none, 0, none.dice)).toEqual([]);
  });

  test("doubles give four moves", () => {
    let s = position({ 24: [0, 2], 13: [0, 2] });
    s = { ...s, phase: "roll", turn: 0 };
    s = act(s, 0, { type: "roll" }, dice(3, 3)).state;
    expect(s.dice).toEqual([3, 3, 3, 3]);
    s = act(s, 0, move(24, 21, 3)).state;
    s = act(s, 0, move(21, 18, 3)).state;
    s = act(s, 0, move(13, 10, 3)).state;
    expect(s.turn).toBe(0);
    expect(s.dice).toEqual([3]);
    s = act(s, 0, move(10, 7, 3)).state;
    expect(s.turn).toBe(1);
    expect(s.phase).toBe("roll");
    checkInvariants(s);
  });
});

describe("bearing off", () => {
  test("exact die and higher die from the highest point", () => {
    const s = position({ 5: [0, 1], 3: [0, 2], 20: [1, 2] }, { dice: [6, 2] });
    expect(stepKeys(legalSteps(s, 0, s.dice))).toEqual(["3>1/2", "5>3/2", "5>off/6"]);
    // A higher die cannot bear off from a lower point while a higher one is occupied.
    expect(game.validate(s, 0, move(3, "off", 6))).toMatchObject({
      ok: false,
      message: "Büyük zarla yalnızca en geride kalan pulunuzu toplayabilirsiniz.",
    });
    const r = act(s, 0, move(5, "off", 6));
    expect(r.state.off[0]).toBe(13);
    // Now 3 is the highest: a 2 bears off... no, 3-2 = 1 moves; exact only for a 3.
    expect(stepKeys(legalSteps(r.state, 0, r.state.dice))).toEqual(["3>1/2"]);
  });

  test("bearing off is refused while a checker is outside home", () => {
    const s = position({ 7: [0, 1], 2: [0, 2], 20: [1, 2] }, { dice: [2, 1] });
    expect(game.validate(s, 0, move(2, "off", 2))).toMatchObject({
      ok: false,
      message: "Tüm pullarınız eve gelmeden pul toplayamazsınız.",
    });
    expect(stepKeys(legalSteps(s, 0, s.dice))).not.toContain("2>off/2");
    // After bringing the 7 home, bearing off becomes legal with the remaining die.
    const t = act(s, 0, move(7, 6, 1)).state;
    expect(stepKeys(legalSteps(t, 0, t.dice))).toContain("2>off/2");
  });

  test("a checker on the bar forbids bearing off", () => {
    const s = position({ 2: [0, 2], 20: [1, 2] }, { bar: [1, 0], dice: [2, 1] });
    expect(game.validate(s, 0, move(2, "off", 2)).ok).toBe(false);
  });

  test("black bears off from 19–24", () => {
    const s = position({ 23: [1, 1], 20: [1, 1], 5: [0, 2] }, { turn: 1, dice: [6, 2] });
    expect(stepKeys(legalSteps(s, 1, s.dice))).toEqual(["20>22/2", "20>off/6", "23>off/2"]);
  });
});

describe("automatic pass", () => {
  test("a roll with no legal move passes the turn and is shown in lastRoll", () => {
    let s = position(
      { 19: [1, 2], 20: [1, 2], 21: [1, 2], 22: [1, 2], 23: [1, 2], 24: [1, 2], 6: [0, 2] },
      { bar: [1, 0] },
    );
    s = { ...s, phase: "roll", turn: 0, dice: [] };
    const r = act(s, 0, { type: "roll" }, dice(4, 2));
    expect(r.state.turn).toBe(1);
    expect(r.state.phase).toBe("roll");
    expect(r.state.lastRoll).toEqual({ seat: 0, dice: [4, 2], blocked: true });
    expect(r.events.map((e) => e.type)).toEqual(["rolled", "turn_passed"]);
    checkInvariants(r.state);
  });

  test("the turn passes when the remaining die cannot be played", () => {
    const s = position(
      { 9: [0, 1], 3: [1, 2], 1: [1, 2] },
      { dice: [6, 2], lastRoll: { seat: 0, dice: [6, 2], blocked: false } },
    );
    const r = act(s, 0, move(9, 7, 2));
    expect(r.state.turn).toBe(1);
    expect(r.state.lastRoll?.blocked).toBe(true);
    expect(r.events.at(-1)?.type).toBe("turn_passed");
  });
});

describe("scoring and match", () => {
  test("oyun scores 1 point and the next game re-runs the opening", () => {
    const s = position({ 1: [0, 1], 20: [1, 3] }, { dice: [1, 3], off: [14, 12] });
    // Only one die can be played (the last checker), so the higher-die rule requires the 3.
    expect(game.validate(s, 0, move(1, "off", 1)).ok).toBe(false);
    const r = act(s, 0, move(1, "off", 3));
    expect(r.state.lastGame).toEqual({ winner: 0, points: 1, mars: false });
    expect(r.state.score).toEqual([1, 0]);
    expect(r.state.phase).toBe("gameOver");
    expect(game.outcome(r.state)).toBeNull();
    expect(game.activeSeats(r.state)).toEqual([0, 1]);
    const next = act(r.state, 1, { type: "roll" }, dice(5)).state;
    expect(next.phase).toBe("opening");
    expect(next.gameNumber).toBe(2);
    expect(next.points).toEqual(initialPoints());
    expect(next.openingRolls).toEqual([null, 5]);
    expect(next.score).toEqual([1, 0]);
    checkInvariants(next);
  });

  test("mars scores 2 and the match ends at matchPoints", () => {
    const s = position({ 1: [0, 1], 20: [1, 15] }, { dice: [2, 3], off: [14, 0], score: [3, 2] });
    const r = act(s, 0, move(1, "off", 3));
    expect(r.state.lastGame).toEqual({ winner: 0, points: 2, mars: true });
    expect(r.state.score).toEqual([5, 2]);
    expect(r.state.phase).toBe("matchOver");
    expect(game.outcome(r.state)).toEqual({ winnerSeats: [0], scores: { 0: 5, 1: 2 }, reason: "match" });
    expect(game.activeSeats(r.state)).toEqual([]);
    expect(game.validate(r.state, 1, { type: "roll" })).toMatchObject({ ok: false, code: "INVALID_STATE" });
  });

  test("a 1-point match ends after one game; black can win too", () => {
    const s = position({ 24: [1, 1], 6: [0, 2] }, { turn: 1, dice: [1, 4], off: [13, 14], config: { matchPoints: 1 } });
    const r = act(s, 1, move(24, "off", 4));
    expect(r.state.phase).toBe("matchOver");
    expect(game.outcome(r.state)?.winnerSeats).toEqual([1]);
  });

  test("resignation concedes the match at any time, also out of turn", () => {
    const { state } = setup();
    expect(game.validate(state, 1, { type: "resign" }).ok).toBe(true);
    const s = act(state, 1, { type: "resign" }).state;
    expect(game.outcome(s)).toEqual({ winnerSeats: [0], scores: { 0: 0, 1: 0 }, reason: "resign" });
    const mid = position({ 13: [0, 2] }, { turn: 0, dice: [3, 1] });
    expect(game.outcome(act(mid, 0, { type: "resign" }).state)?.winnerSeats).toEqual([1]);
  });
});

describe("dice come only from rng", () => {
  test("identical seeds reproduce identical games; different seeds differ", () => {
    const run = (seed: number) => playout(seed, 300, uniform).trace;
    expect(run(7)).toEqual(run(7));
    expect(run(7)).not.toEqual(run(8));
  });
});

type Strategy = (state: TavlaState, actions: TavlaAction[], rng: Rng) => TavlaAction;

const uniform: Strategy = (_s, actions, rng) => actions[rng.int(actions.length)] as TavlaAction;

/** Directed strategy: bear off when possible, then hit, then avoid leaving blots, then random. */
const directed: Strategy = (state, actions, rng) => {
  const moves = actions.filter((a): a is Extract<TavlaAction, { type: "move" }> => a.type === "move");
  if (moves.length === 0) return uniform(state, actions, rng);
  const offs = moves.filter((m) => m.to === "off");
  if (offs.length) return offs[rng.int(offs.length)] as TavlaAction;
  const score = (m: (typeof moves)[number]) => {
    const after = game.apply(structuredClone(state), state.turn, m, { rng: new SeededRng(0) }).state;
    const blots = after.points.filter((p) => p.owner === state.turn && p.count === 1).length;
    const hit = (after.bar[1 - state.turn] ?? 0) > (state.bar[1 - state.turn] ?? 0) ? 1 : 0;
    return hit * 10 - blots;
  };
  const best = Math.max(...moves.map(score));
  const top = moves.filter((m) => score(m) === best);
  return top[rng.int(top.length)] as TavlaAction;
};

function playout(seed: number, cap: number, strategy: Strategy, config: Partial<TavlaConfig> = {}) {
  const { state, rng } = setup(config, seed);
  let s = state;
  const trace: string[] = [];
  for (let step = 0; step < cap; step++) {
    if (game.outcome(s)) return { state: s, steps: step, trace, done: true };
    const seat = actor(s);
    const actions = legalActions(s, seat);
    expect(actions.length).toBeGreaterThan(0);
    const action = strategy(s, actions, rng);
    s = game.apply(structuredClone(s), seat, action, { rng }).state;
    trace.push(JSON.stringify(action));
    checkInvariants(s);
  }
  return { state: s, steps: cap, trace, done: game.outcome(s) !== null };
}

describe("playouts", () => {
  // Uniform random play terminates with probability 1 but is not bounded (hits can repeat), so these
  // only check invariants up to the cap.
  test("uniform random playouts keep invariants (50 seeds, capped)", () => {
    for (let seed = 1; seed <= 50; seed++) playout(seed, 400, uniform, { matchPoints: 1 });
  }, 30_000);
  test("directed playouts complete 1-point matches (50 seeds)", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const r = playout(seed, 2_000, directed, { matchPoints: 1 });
      expect(r.done, `seed ${seed} did not finish in ${r.steps} steps`).toBe(true);
      const outcome = game.outcome(r.state);
      const winner = outcome?.winnerSeats[0] as number;
      expect(r.state.off[winner]).toBe(15);
      expect(r.state.score[winner]).toBe(r.state.off[1 - winner] === 0 ? 2 : 1);
    }
  }, 30_000);
  test("directed playouts complete 3-point matches across several games (10 seeds)", () => {
    for (let seed = 101; seed <= 110; seed++) {
      const r = playout(seed, 8_000, directed, { matchPoints: 3 });
      expect(r.done, `seed ${seed}`).toBe(true);
      const winner = game.outcome(r.state)?.winnerSeats[0] as number;
      expect(r.state.score[winner]).toBeGreaterThanOrEqual(3);
      expect(r.state.score[1 - winner]).toBeLessThan(3);
    }
  }, 30_000);
  test("a scripted bear-off race completes", () => {
    let s = position(
      { 2: [0, 2], 1: [0, 1], 24: [1, 2] },
      { phase: "roll", dice: [], off: [12, 13], config: { matchPoints: 1 } },
    );
    s = act(s, 0, { type: "roll" }, dice(2, 1)).state;
    s = act(s, 0, move(2, "off", 2)).state;
    s = act(s, 0, move(1, "off", 1)).state;
    s = act(s, 1, { type: "roll" }, dice(1, 1)).state;
    s = act(s, 1, move(24, "off", 1)).state;
    s = act(s, 1, move(24, "off", 1)).state;
    expect(s.phase).toBe("matchOver");
    expect(game.outcome(s)?.winnerSeats).toEqual([1]);
  });
});

describe("projections", () => {
  test("player and spectator views are equal except seat and legal-step hints", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { state, rng } = setup({ matchPoints: 1 }, seed);
      let s = state;
      for (let i = 0; i < 60 && !game.outcome(s); i++) {
        const spectator = game.projectForSpectator(s);
        expect(spectator.seat).toBeNull();
        expect(spectator.legalSteps).toEqual([]);
        for (const seat of [0, 1]) {
          const v = game.projectForPlayer(s, seat);
          expect(v.seat).toBe(seat);
          expect<TavlaView>({ ...v, seat: null, legalSteps: [] }).toEqual(spectator);
          if (s.phase === "move" && s.turn === seat) expect(v.legalSteps).toEqual(legalSteps(s, seat, s.dice));
          else expect(v.legalSteps).toEqual([]);
          assertJsonRoundTrip(v);
        }
        const seat = actor(s);
        const actions = legalActions(s, seat);
        s = game.apply(structuredClone(s), seat, actions[rng.int(actions.length)] as TavlaAction, { rng }).state;
      }
    }
  }, 30_000);
  test("views expose colours and the public fields", () => {
    const v = game.projectForPlayer(setup().state, 1);
    expect(v.colors).toEqual(["white", "black"]);
    expect(Object.keys(v).sort()).toEqual(
      [
        "bar",
        "colors",
        "dice",
        "gameNumber",
        "lastGame",
        "lastRoll",
        "legalSteps",
        "matchPoints",
        "off",
        "openingRolls",
        "phase",
        "points",
        "resignedBy",
        "score",
        "seat",
        "turn",
      ].sort(),
    );
  });
});
