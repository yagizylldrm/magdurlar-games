/**
 * Pure Tavla movement rules over a board position: single steps, bearing off, and the set of legal
 * next steps under the maximum-dice and higher-die rules. No I/O and no randomness.
 */
import {
  absolutePoint,
  relativePoint,
  type TavlaFrom,
  type TavlaPoint,
  type TavlaStep,
} from "@magdurlar/shared/games/tavla";

export interface Position {
  /** Index 0 is point 1. */
  points: TavlaPoint[];
  bar: [number, number];
  off: [number, number];
}

export function clonePosition(pos: Position): Position {
  return { points: pos.points.map((p) => ({ ...p })), bar: [...pos.bar], off: [...pos.off] };
}

function pointAt(pos: Position, point: number): TavlaPoint {
  const pt = pos.points[point - 1];
  if (!pt) throw new Error(`no point ${point}`);
  return pt;
}

/** Highest relative point (distance from the bear-off edge) holding one of `seat`'s checkers; 0 if none. */
export function highestRelative(pos: Position, seat: number): number {
  if (pos.bar[seat] ?? 0) return 25;
  let best = 0;
  pos.points.forEach((pt, i) => {
    if (pt.owner === seat && pt.count > 0) best = Math.max(best, relativePoint(seat, i + 1));
  });
  return best;
}

/** True when every checker of `seat` still in play is in its home board (relative points 1–6). */
export function allHome(pos: Position, seat: number): boolean {
  return highestRelative(pos, seat) <= 6;
}

export type StepProblem = "bar-first" | "no-checker" | "blocked" | "not-home" | "not-highest";

/** The step a checker at `from` makes with `die`, or why it cannot move. */
export function stepFor(pos: Position, seat: number, from: TavlaFrom, die: number): TavlaStep | StepProblem {
  const opponent = 1 - seat;
  let rel: number;
  if (from === "bar") {
    if ((pos.bar[seat] ?? 0) === 0) return "no-checker";
    rel = 25;
  } else {
    if ((pos.bar[seat] ?? 0) > 0) return "bar-first";
    const pt = pos.points[from - 1];
    if (!pt || pt.owner !== seat || pt.count === 0) return "no-checker";
    rel = relativePoint(seat, from);
  }
  const target = rel - die;
  if (target >= 1) {
    const to = absolutePoint(seat, target);
    const pt = pointAt(pos, to);
    if (pt.owner === opponent && pt.count >= 2) return "blocked";
    return { from, to, die };
  }
  if (!allHome(pos, seat)) return "not-home";
  // An exact die bears off; a higher die only from the highest occupied point.
  if (target < 0 && highestRelative(pos, seat) !== rel) return "not-highest";
  return { from, to: "off", die };
}

/** Applies a step (assumed legal) to `pos` in place. Returns true if it hit an opposing blot. */
export function applyStep(pos: Position, seat: number, step: TavlaStep): boolean {
  if (step.from === "bar") pos.bar[seat] = (pos.bar[seat] ?? 0) - 1;
  else {
    const src = pointAt(pos, step.from);
    src.count -= 1;
    if (src.count === 0) src.owner = null;
  }
  if (step.to === "off") {
    pos.off[seat] = (pos.off[seat] ?? 0) + 1;
    return false;
  }
  const dst = pointAt(pos, step.to);
  let hit = false;
  if (dst.owner !== null && dst.owner !== seat) {
    // Only a single checker (a blot) can be here; stepFor refuses blocked points.
    const opponent = dst.owner;
    pos.bar[opponent] = (pos.bar[opponent] ?? 0) + dst.count;
    dst.count = 0;
    hit = true;
  }
  dst.owner = seat;
  dst.count += 1;
  return hit;
}

function withoutDie(dice: readonly number[], die: number): number[] {
  const rest = [...dice];
  rest.splice(rest.indexOf(die), 1);
  return rest;
}

/** Every single step playable with one of `dice`, ignoring the maximum-dice rule. */
export function candidateSteps(pos: Position, seat: number, dice: readonly number[]): TavlaStep[] {
  const sources: TavlaFrom[] =
    (pos.bar[seat] ?? 0) > 0
      ? ["bar"]
      : pos.points.flatMap((pt, i) => (pt.owner === seat && pt.count > 0 ? [i + 1] : []));
  const out: TavlaStep[] = [];
  for (const die of new Set(dice)) {
    for (const from of sources) {
      const step = stepFor(pos, seat, from, die);
      if (typeof step !== "string") out.push(step);
    }
  }
  return out;
}

/** Largest number of `dice` that can be played in sequence from `pos` (depth-first, stops early at all dice). */
export function maxDiceUsable(pos: Position, seat: number, dice: readonly number[]): number {
  if (dice.length === 0) return 0;
  let best = 0;
  for (const step of candidateSteps(pos, seat, dice)) {
    const next = clonePosition(pos);
    applyStep(next, seat, step);
    const used = 1 + maxDiceUsable(next, seat, withoutDie(dice, step.die));
    if (used > best) best = used;
    if (best === dice.length) break;
  }
  return best;
}

/**
 * Legal next steps: those that begin a sequence using the maximum number of dice. When only one of two
 * different dice can be played, the larger one must be played if possible.
 */
export function legalSteps(pos: Position, seat: number, dice: readonly number[]): TavlaStep[] {
  const scored = candidateSteps(pos, seat, dice).map((step) => {
    const next = clonePosition(pos);
    applyStep(next, seat, step);
    return { step, used: 1 + maxDiceUsable(next, seat, withoutDie(dice, step.die)) };
  });
  if (scored.length === 0) return [];
  const max = Math.max(...scored.map((s) => s.used));
  let legal = scored.filter((s) => s.used === max).map((s) => s.step);
  const [a, b] = dice;
  if (max === 1 && dice.length === 2 && a !== b) {
    const high = Math.max(a ?? 0, b ?? 0);
    const withHigh = legal.filter((s) => s.die === high);
    if (withHigh.length > 0) legal = withHigh;
  }
  return legal;
}

/** A position together with the dice still to be played. */
export interface TurnPosition extends Position {
  dice: number[];
}

/** A new position: `start` with the already validated `steps` played on it. */
export function replay(start: TurnPosition, seat: number, steps: readonly TavlaStep[]): TurnPosition {
  const next = { ...clonePosition(start), dice: [...start.dice] };
  for (const step of steps) {
    applyStep(next, seat, step);
    next.dice = withoutDie(next.dice, step.die);
  }
  return next;
}

export function samePosition(a: TurnPosition, b: TurnPosition): boolean {
  const key = (p: TurnPosition) => JSON.stringify([p.points.map((pt) => [pt.owner, pt.count]), p.bar, p.off, p.dice]);
  return key(a) === key(b);
}

export function sameStep(a: TavlaStep, b: TavlaStep): boolean {
  return a.from === b.from && a.to === b.to && a.die === b.die;
}

/** Checkers of `seat` on the board, on the bar and borne off. */
export function checkerTotal(pos: Position, seat: number): number {
  return (
    pos.points.reduce((sum, pt) => (pt.owner === seat ? sum + pt.count : sum), 0) +
    (pos.bar[seat] ?? 0) +
    (pos.off[seat] ?? 0)
  );
}
