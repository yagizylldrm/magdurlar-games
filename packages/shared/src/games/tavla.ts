/**
 * Browser-safe Tavla (Turkish backgammon) contracts: view, action and config input types plus pure
 * board helpers. Tavla is a perfect-information game, so nothing here is secret.
 *
 * Points are numbered 1–24 from seat 0's perspective. Seat 0 (white) moves 24 → 1 (home 1–6);
 * seat 1 (black) moves 1 → 24 (home 19–24).
 */

export const TAVLA_CHECKERS = 15;
export const TAVLA_MATCH_POINTS = [1, 3, 5, 7] as const;
export type TavlaMatchPoints = (typeof TAVLA_MATCH_POINTS)[number];
export const TAVLA_DEFAULT_MATCH_POINTS: TavlaMatchPoints = 5;

export type TavlaColor = "white" | "black";
export const TAVLA_COLORS: readonly [TavlaColor, TavlaColor] = ["white", "black"];

export type TavlaPhase = "opening" | "roll" | "move" | "gameOver" | "matchOver";

/** A checker source: a point 1–24 or the bar. */
export type TavlaFrom = number | "bar";
/** A checker destination: a point 1–24 or borne off. */
export type TavlaTo = number | "off";

export interface TavlaStep {
  from: TavlaFrom;
  to: TavlaTo;
  die: number;
}

export interface TavlaPoint {
  owner: number | null;
  count: number;
}

export interface TavlaLastRoll {
  seat: number;
  /** The two dice as rolled. */
  dice: [number, number];
  /** True when the turn ended with dice left unused because no legal move remained (automatic pass). */
  blocked: boolean;
}

export interface TavlaLastGame {
  winner: number;
  points: number;
  mars: boolean;
}

/** Room-creation config accepted by the server (every key optional; defaults apply). */
export interface TavlaConfigInput {
  matchPoints?: TavlaMatchPoints;
}

export type TavlaAction =
  | { type: "roll" }
  | { type: "move"; from: TavlaFrom; to: TavlaTo; die: number }
  | { type: "resign" }
  /** Takes back the last provisional step of the current turn. */
  | { type: "undo" }
  /** Takes back every provisional step of the current turn. */
  | { type: "reset" }
  /** Commits the turn; only possible once no further step can be played. */
  | { type: "confirm" };

export interface TavlaPlayedStep extends TavlaStep {
  hit: boolean;
}

/** The unconfirmed turn, identical for every viewer. */
export interface TavlaDraftView {
  /** Provisional steps this turn, oldest first. */
  moves: TavlaPlayedStep[];
  /** Number of dice that can still be played. */
  playable: number;
  canConfirm: boolean;
}

/** Projection sent to players and spectators (perfect information; only `seat` and `legalSteps` differ). */
export interface TavlaView {
  /** Recipient's seat, or null for spectators. */
  seat: number | null;
  colors: [TavlaColor, TavlaColor];
  /** Index 0 is point 1. */
  points: TavlaPoint[];
  bar: [number, number];
  off: [number, number];
  phase: TavlaPhase;
  turn: number;
  /** Dice still to be played this turn. */
  dice: number[];
  lastRoll: TavlaLastRoll | null;
  openingRolls: [number | null, number | null];
  /** Legal next steps for the recipient when it is their move; empty otherwise. A hint only. */
  legalSteps: TavlaStep[];
  matchPoints: number;
  score: [number, number];
  gameNumber: number;
  lastGame: TavlaLastGame | null;
  /** Seat that resigned the match, if any. */
  resignedBy: number | null;
  /** Set during a "move" turn, null otherwise. Absent when an older API sent the view. */
  draft?: TavlaDraftView | null;
}

export type TavlaPlayerView = TavlaView;
export type TavlaSpectatorView = TavlaView;

/** Distance of a point from `seat`'s bear-off edge (1–24); the bar is 25. */
export function relativePoint(seat: number, point: number): number {
  return seat === 0 ? point : 25 - point;
}

/** Inverse of `relativePoint` for 1–24. */
export function absolutePoint(seat: number, relative: number): number {
  return seat === 0 ? relative : 25 - relative;
}

/** Turkish label for a step endpoint. */
export function tavlaPlaceLabel(place: TavlaFrom | TavlaTo): string {
  if (place === "bar") return "kırık";
  if (place === "off") return "dışarı";
  return `${place}. hane`;
}

export function isTavlaView(view: unknown): view is TavlaView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  return (
    Array.isArray(v.points) &&
    v.points.length === 24 &&
    Array.isArray(v.bar) &&
    Array.isArray(v.off) &&
    Array.isArray(v.dice) &&
    Array.isArray(v.legalSteps) &&
    Array.isArray(v.openingRolls) &&
    typeof v.phase === "string" &&
    typeof v.turn === "number"
  );
}
