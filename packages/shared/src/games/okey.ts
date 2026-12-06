/**
 * Browser-safe contracts for Okey and 101 Okey (`okey`, `okey-101`): tile encoding, meld analysis,
 * view and action types. Public rules only; nothing secret lives here.
 *
 * Tile ids 0–103 encode colour, copy and number: id = colour * 26 + copy * 13 + (number - 1).
 * Ids 104 and 105 are the two false jokers (sahte okey).
 */

export const TILE_COUNT = 106;
export const FALSE_JOKERS: readonly number[] = [104, 105];

export type OkeyColor = 0 | 1 | 2 | 3;
export const OKEY_COLORS: readonly OkeyColor[] = [0, 1, 2, 3];
/** Turkish colour names, indexed by colour. */
export const OKEY_COLOR_LABELS: readonly string[] = ["Sarı", "Mavi", "Siyah", "Kırmızı"];

export interface TileFace {
  color: OkeyColor;
  /** 1–13. */
  n: number;
}

export function isValidTileId(id: number): boolean {
  return Number.isInteger(id) && id >= 0 && id < TILE_COUNT;
}

export function isFalseJoker(id: number): boolean {
  return id === 104 || id === 105;
}

/** Printed face of a tile, or null for a false joker. */
export function tileFace(id: number): TileFace | null {
  if (!isValidTileId(id) || isFalseJoker(id)) return null;
  return { color: Math.floor(id / 26) as OkeyColor, n: (id % 13) + 1 };
}

/** The okey (wild tile) is the indicator's colour with number + 1; 13 wraps to 1. */
export function okeyFromIndicator(indicator: TileFace): TileFace {
  return { color: indicator.color, n: (indicator.n % 13) + 1 };
}

/** True for the two real tiles that are wild this hand (false jokers are not wild). */
export function isWild(id: number, okey: TileFace): boolean {
  const face = tileFace(id);
  return face !== null && face.color === okey.color && face.n === okey.n;
}

/** Fixed value of a non-wild tile: its face, or the okey's face for a false joker. Null for wild tiles. */
export function effectiveFace(id: number, okey: TileFace): TileFace | null {
  if (isWild(id, okey)) return null;
  if (isFalseJoker(id)) return { ...okey };
  return tileFace(id);
}

/** Value of a tile left in hand at the end of a 101 hand: an okey counts 101, a false joker the okey's number. */
export function handTileValue(id: number, okey: TileFace): number {
  if (isWild(id, okey)) return 101;
  return effectiveFace(id, okey)?.n ?? 0;
}

export function tileLabel(id: number, okey?: TileFace): string {
  if (isFalseJoker(id)) return "Sahte okey";
  const face = tileFace(id);
  if (!face) return "Bilinmeyen taş";
  const base = `${OKEY_COLOR_LABELS[face.color]} ${face.n}`;
  return okey && isWild(id, okey) ? `${base} (okey)` : base;
}

// ---------------------------------------------------------------------------
// Melds
// ---------------------------------------------------------------------------

/**
 * A run occupies positions start..start+length-1; position 14 is a 1 played after 13 (12-13-1).
 * Tiles are listed in position order.
 */
export interface RunShape {
  kind: "run";
  color: OkeyColor | null;
  start: number;
  tiles: number[];
}
export interface SetShape {
  kind: "set";
  n: number | null;
  tiles: number[];
}
export interface PairShape {
  kind: "pair";
  tiles: number[];
}
export type MeldShape = RunShape | SetShape | PairShape;

function hasDuplicates(tiles: readonly number[]): boolean {
  return new Set(tiles).size !== tiles.length;
}

/** Arranges tiles at positions start..start+len-1 or returns null. */
function placeRun(tiles: readonly number[], start: number, okey: TileFace): number[] | null {
  const len = tiles.length;
  const slots: (number | null)[] = Array.from({ length: len }, () => null);
  const wilds: number[] = [];
  const ones: number[] = [];
  for (const id of tiles) {
    const face = effectiveFace(id, okey);
    if (!face) {
      wilds.push(id);
      continue;
    }
    if (face.n === 1) {
      ones.push(id);
      continue;
    }
    const index = face.n - start;
    if (index < 0 || index >= len || slots[index] !== null) return null;
    slots[index] = id;
  }
  for (const id of ones) {
    const low = 1 - start;
    const high = 14 - start;
    if (low >= 0 && low < len && slots[low] === null) slots[low] = id;
    else if (high >= 0 && high < len && slots[high] === null) slots[high] = id;
    else return null;
  }
  for (let i = 0; i < len; i++) {
    if (slots[i] === null) {
      const wild = wilds.pop();
      if (wild === undefined) return null;
      slots[i] = wild;
    }
  }
  return slots as number[];
}

/**
 * Same colour, consecutive numbers, 3+ tiles; 1 may follow 13 but nothing follows that 1.
 * Wild tiles fill gaps. With several possible arrangements the highest-valued one is chosen.
 */
export function analyzeRun(tiles: readonly number[], okey: TileFace): RunShape | null {
  if (tiles.length < 3 || tiles.length > 14 || hasDuplicates(tiles) || !tiles.every(isValidTileId)) return null;
  let color: OkeyColor | null = null;
  for (const id of tiles) {
    const face = effectiveFace(id, okey);
    if (!face) continue;
    if (color === null) color = face.color;
    else if (face.color !== color) return null;
  }
  let best: RunShape | null = null;
  for (let start = 15 - tiles.length; start >= 1; start--) {
    const placed = placeRun(tiles, start, okey);
    if (!placed) continue;
    const shape: RunShape = { kind: "run", color, start, tiles: placed };
    // Highest value wins (a 1 after 13 counts 1, so the highest start is not always the best); ties keep the higher start.
    if (!best || meldValue(shape) > meldValue(best)) best = shape;
  }
  return best;
}

/** 3–4 tiles of the same number in different colours; wild tiles fill missing colours. */
export function analyzeSet(tiles: readonly number[], okey: TileFace): SetShape | null {
  if (tiles.length < 3 || tiles.length > 4 || hasDuplicates(tiles) || !tiles.every(isValidTileId)) return null;
  let n: number | null = null;
  const colors = new Set<OkeyColor>();
  for (const id of tiles) {
    const face = effectiveFace(id, okey);
    if (!face) continue;
    if (n === null) n = face.n;
    else if (face.n !== n) return null;
    if (colors.has(face.color)) return null;
    colors.add(face.color);
  }
  return { kind: "set", n, tiles: [...tiles] };
}

/** Two identical tiles (same colour and number); a wild tile matches anything. */
export function analyzePair(tiles: readonly number[], okey: TileFace): PairShape | null {
  if (tiles.length !== 2 || hasDuplicates(tiles) || !tiles.every(isValidTileId)) return null;
  const [a, b] = tiles.map((id) => effectiveFace(id, okey));
  if (a && b && (a.color !== b.color || a.n !== b.n)) return null;
  return { kind: "pair", tiles: [...tiles] };
}

/**
 * A run or a set. Wild tiles can make a group both (e.g. a 1 and two okeys); then the higher-valued shape
 * is used, and a set on a tie.
 */
export function analyzeMeld(tiles: readonly number[], okey: TileFace): RunShape | SetShape | null {
  const set = analyzeSet(tiles, okey);
  const run = analyzeRun(tiles, okey);
  if (set && run) return meldValue(run) > meldValue(set) ? run : set;
  return set ?? run;
}

/**
 * Point value of a run or set for the 101 opening: each tile counts as the number it stands for
 * (wild tiles included). A 1 played after 13 counts 1. A set made only of wild tiles counts 0.
 */
export function meldValue(shape: RunShape | SetShape): number {
  if (shape.kind === "set") return (shape.n ?? 0) * shape.tiles.length;
  let total = 0;
  for (let i = 0; i < shape.tiles.length; i++) {
    const position = shape.start + i;
    total += position === 14 ? 1 : position;
  }
  return total;
}

/**
 * Returns the run or set with `tile` added (lay-off, işleme), or null when it does not fit.
 * A wild tile goes to the high end of a run when possible, otherwise the low end.
 */
export function extendMeld(shape: RunShape | SetShape, tile: number, okey: TileFace): RunShape | SetShape | null {
  if (!isValidTileId(tile) || shape.tiles.includes(tile)) return null;
  if (shape.kind === "set") return analyzeSet([...shape.tiles, tile], okey);
  const end = shape.start + shape.tiles.length - 1;
  const face = effectiveFace(tile, okey);
  if (face && shape.color !== null && face.color !== shape.color) return null;
  const canAppend = (n: number) => end < 14 && (n === end + 1 || (n === 1 && end === 13));
  const canPrepend = (n: number) => shape.start > 1 && n === shape.start - 1;
  if (!face) {
    if (end < 14) return { ...shape, tiles: [...shape.tiles, tile] };
    if (shape.start > 1) return { ...shape, start: shape.start - 1, tiles: [tile, ...shape.tiles] };
    return null;
  }
  if (canAppend(face.n)) return { ...shape, color: face.color, tiles: [...shape.tiles, tile] };
  if (canPrepend(face.n)) return { ...shape, color: face.color, start: shape.start - 1, tiles: [tile, ...shape.tiles] };
  return null;
}

/** Sum of the opening value of runs and sets; null if any group is not a run or set. */
export function openingValue(groups: readonly (readonly number[])[], okey: TileFace): number | null {
  let total = 0;
  for (const group of groups) {
    const shape = analyzeMeld(group, okey);
    if (!shape) return null;
    total += meldValue(shape);
  }
  return total;
}

export const OPEN_THRESHOLD = 101;
export const OPEN_MIN_PAIRS = 5;

// ---------------------------------------------------------------------------
// Config, actions and views
// ---------------------------------------------------------------------------

export type OkeyVariant = "okey" | "okey-101";

export interface OkeyConfigInput {
  startingPoints?: 10 | 20 | 30;
}
export interface Okey101ConfigInput {
  pairs?: boolean;
  hands?: 1 | 3 | 5 | 7 | 9 | 11;
}
export const OKEY_STARTING_POINTS = [10, 20, 30] as const;
export const OKEY101_HANDS = [1, 3, 5, 7, 9, 11] as const;

export type OkeyAction =
  | { type: "draw"; from: "stock" | "discard" }
  | { type: "discard"; tile: number }
  | { type: "finish"; discard: number; groups: number[][] };

export type Okey101Action =
  | { type: "draw" }
  | { type: "discard"; tile: number }
  | { type: "open"; melds: number[][] }
  | { type: "layoff"; tile: number; meldId: number }
  | { type: "layNew"; melds: number[][] }
  | { type: "takeAndOpen"; melds: number[][] }
  | { type: "takeAndLayoff"; meldId: number }
  | { type: "finish"; melds?: number[][]; layoffs?: { tile: number; meldId: number }[]; discard: number };

export type OkeyPhase = "draw" | "discard" | "complete";

/** How the previous hand ended: by melds, by seven/five-plus pairs, or with no finish (stock exhausted). */
export type OkeyHandEnd = "melds" | "pairs" | "void";

export interface OkeyLastHand {
  winner: number | null;
  how: OkeyHandEnd;
  /** Points (Okey) or score (101) change per seat in that hand, penalties excluded. */
  deltas: number[];
  /** True if the finishing discard was an okey tile. */
  okeyDiscard: boolean;
}

interface OkeyCommonView {
  dealer: number;
  /** Seat to act, or null when the game is over. */
  turn: number | null;
  phase: OkeyPhase;
  /** Indicator tile id (face up). */
  indicator: number;
  okey: TileFace;
  stockCount: number;
  /** Face-up discard pile of each seat, oldest first. */
  discards: number[][];
  rackCounts: number[];
  lastHand: OkeyLastHand | null;
  handNumber: number;
}

export interface OkeyPublicView extends OkeyCommonView {
  variant: "okey";
  points: number[];
  startingPoints: number;
}

export interface Okey101TableMeld {
  id: number;
  owner: number;
  kind: "run" | "set" | "pairs";
  /** Tiles in display order (runs in position order). */
  tiles: number[];
}

export interface Okey101PublicView extends OkeyCommonView {
  variant: "okey-101";
  table: Okey101TableMeld[];
  opened: (null | "melds" | "pairs")[];
  /** Cumulative score per seat (lower is better). */
  scores: number[];
  teamScores: Record<number, number> | null;
  teams: (number | null)[];
  hands: number;
  /** Most recent +101 penalty this game (işlek taş or okey discard), for display. */
  lastPenalty: Okey101Penalty | null;
}

export interface Okey101Penalty {
  seat: number;
  reason: "islek" | "okey";
  hand: number;
}

export const OKEY101_PENALTY = 101;

export interface OkeyPlayerExtras {
  seat: number;
  rack: number[];
  /** Server-computed hint: the previous seat's discard may be taken now. */
  canTakeDiscard: boolean;
}

export type OkeyPlayerView = OkeyPublicView & OkeyPlayerExtras;
export type Okey101PlayerView = Okey101PublicView & OkeyPlayerExtras;
export type OkeySpectatorView = OkeyPublicView;
export type Okey101SpectatorView = Okey101PublicView;
export type OkeyAnyView = OkeyPublicView | Okey101PublicView | OkeyPlayerView | Okey101PlayerView;

/** Seat whose discard pile the given seat may take from (play passes from seat s to s + 1). */
export function previousSeat(seat: number, seatCount = 4): number {
  return (seat + seatCount - 1) % seatCount;
}
