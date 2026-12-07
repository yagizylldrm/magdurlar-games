import {
  analyzeMeld,
  analyzePair,
  analyzeSet,
  effectiveFace,
  extendMeld,
  isFalseJoker,
  isWild,
  meldValue,
  OPEN_MIN_PAIRS,
  OPEN_THRESHOLD,
  type RunShape,
  type SetShape,
  type TileFace,
  tileFace,
} from "../packages/shared/src/games/okey.ts";

/**
 * A small, honest 101 Okey player for end-to-end tests: it only decides *what* to do from a player's own
 * projection (rack, table, okey); the specs then perform every step through the real UI. It is not a strong
 * player: it opens when runs/sets reach 101 (or five pairs exist), lays tiles onto existing melds,
 * finishes when one tile is left, and otherwise discards its least useful tile.
 */

export interface BotTableMeld {
  id: number;
  kind: "run" | "set" | "pairs";
  tiles: number[];
  /** Not part of the public view: a run's start is inferred from its tiles, which are in position order. */
  start?: number | null;
}

export interface BotView {
  rack: readonly number[];
  okey: TileFace;
  opened: "melds" | "pairs" | null;
  table: readonly BotTableMeld[];
}

export type BotStep =
  | { type: "open"; melds: number[][] }
  | { type: "layNew"; melds: number[][] }
  | { type: "layoff"; tile: number; meldId: number }
  | { type: "finish"; discard: number }
  | { type: "discard"; tile: number };

const MAX_NODES = 60_000;

function faceKey(id: number): string | null {
  const face = tileFace(id);
  return face ? `${face.color}:${face.n}` : null;
}

/** Candidate runs and sets built only from non-wild tiles of the rack, as tile-id groups. */
function candidates(rack: readonly number[], okey: TileFace): number[][] {
  const byFace = new Map<string, number[]>();
  for (const id of rack) {
    if (isWild(id, okey) || isFalseJoker(id)) continue;
    const key = faceKey(id);
    if (key) byFace.set(key, [...(byFace.get(key) ?? []), id]);
  }
  const groups: number[][] = [];
  for (let n = 1; n <= 13; n++) {
    const tiles: number[] = [];
    for (let color = 0; color < 4; color++) {
      const first = byFace.get(`${color}:${n}`)?.[0];
      if (first !== undefined) tiles.push(first);
    }
    if (tiles.length >= 3) {
      groups.push(tiles);
      if (tiles.length === 4) for (let skip = 0; skip < 4; skip++) groups.push(tiles.filter((_, i) => i !== skip));
    }
  }
  for (let color = 0; color < 4; color++) {
    for (let start = 1; start <= 12; start++) {
      for (let end = start + 2; end <= 14; end++) {
        const tiles: number[] = [];
        for (let n = start; n <= end; n++) {
          const id = byFace.get(`${color}:${n === 14 ? 1 : n}`)?.[0];
          if (id === undefined) break;
          tiles.push(id);
        }
        if (tiles.length === end - start + 1) groups.push(tiles);
      }
    }
  }
  return groups.filter((g) => new Set(g).size === g.length && analyzeMeld(g, okey) !== null);
}

/** The best set of disjoint runs/sets by opening value (depth-first, bounded). */
export function bestOpening(rack: readonly number[], okey: TileFace): { melds: number[][]; total: number } {
  const groups = candidates(rack, okey)
    .map((tiles) => {
      const shape = analyzeMeld(tiles, okey);
      return { tiles, value: shape ? meldValue(shape) : 0 };
    })
    .sort((a, b) => b.value - a.value);
  let best = { melds: [] as number[][], total: 0 };
  let nodes = 0;
  const walk = (from: number, used: Set<number>, chosen: number[][], total: number) => {
    if (total > best.total) best = { melds: chosen.map((g) => [...g]), total };
    if (best.total >= 160 || nodes++ > MAX_NODES) return;
    for (let i = from; i < groups.length; i++) {
      const group = groups[i];
      if (!group || group.tiles.some((t) => used.has(t))) continue;
      for (const t of group.tiles) used.add(t);
      chosen.push(group.tiles);
      walk(i + 1, used, chosen, total + group.value);
      chosen.pop();
      for (const t of group.tiles) used.delete(t);
    }
  };
  walk(0, new Set(), [], 0);
  return best;
}

/** Disjoint identical pairs of the rack (a pair opening needs at least five). */
export function pairsOf(rack: readonly number[], okey: TileFace): number[][] {
  const seen = new Map<string, number>();
  const pairs: number[][] = [];
  for (const id of rack) {
    if (isWild(id, okey) || isFalseJoker(id)) continue;
    const key = faceKey(id);
    if (!key) continue;
    const other = seen.get(key);
    if (other === undefined) seen.set(key, id);
    else {
      pairs.push([other, id]);
      seen.delete(key);
    }
  }
  return pairs.filter((p) => analyzePair(p, okey) !== null);
}

/** The meld as the table holds it: tiles are in position order, so a run's start follows from any known tile. */
function shapeOfMeld(meld: BotTableMeld, okey: TileFace): RunShape | SetShape | null {
  if (meld.kind === "set") return analyzeSet(meld.tiles, okey);
  if (meld.kind !== "run") return null;
  const faces = meld.tiles.map((id) => effectiveFace(id, okey));
  const color = faces.find((face) => face !== null)?.color ?? null;
  let start: number | null = null;
  for (let i = 0; i < faces.length && start === null; i++) {
    const face = faces[i];
    if (!face) continue;
    // A 1 after the 13 sits at position 14; a leading 1 sits at position 1.
    const position = face.n === 1 && i > 0 ? 14 : face.n;
    start = position - i;
  }
  if (start === null || start < 1) return analyzeMeld(meld.tiles, okey);
  return { kind: "run", color, start, tiles: [...meld.tiles] };
}

function fitsTable(view: BotView, id: number): number | null {
  for (const meld of view.table) {
    if (meld.kind === "pairs") continue;
    const shape = shapeOfMeld(meld, view.okey);
    if (shape && extendMeld(shape, id, view.okey) !== null) return meld.id;
  }
  return null;
}

function discardChoice(view: BotView, rack: readonly number[]): number {
  const faces = rack.map((id) => ({ id, face: tileFace(id) }));
  const score = (id: number): number => {
    if (isWild(id, view.okey)) return 1000;
    const face = tileFace(id);
    if (!face) return 500;
    let value = 0;
    for (const other of faces) {
      if (other.id === id || !other.face) continue;
      if (other.face.n === face.n && other.face.color !== face.color) value += 2;
      if (other.face.color === face.color && Math.abs(other.face.n - face.n) <= 2 && other.face.n !== face.n)
        value += 2;
      if (other.face.color === face.color && other.face.n === face.n) value += 1;
    }
    // An opened player avoids feeding the table: a tile that fits a meld costs a penalty.
    return value + (view.opened && fitsTable(view, id) !== null ? 400 : 0);
  };
  return [...rack].sort((a, b) => score(a) - score(b))[0] as number;
}

/** What to do next in the discard phase (after drawing). */
export function nextStep(view: BotView): BotStep {
  const rack = view.rack;
  if (view.opened === null) {
    const plan = bestOpening(rack, view.okey);
    const used = new Set(plan.melds.flat());
    if (plan.total >= OPEN_THRESHOLD && rack.length - used.size >= 1) return { type: "open", melds: plan.melds };
    const pairs = pairsOf(rack, view.okey);
    if (pairs.length >= OPEN_MIN_PAIRS && rack.length - pairs.length * 2 >= 1) {
      return { type: "open", melds: pairs };
    }
    return { type: "discard", tile: discardChoice(view, rack) };
  }
  if (rack.length === 1) return { type: "finish", discard: rack[0] as number };
  if (view.opened === "melds") {
    const more = bestOpening(rack, view.okey);
    if (more.melds.length > 0 && rack.length - more.melds.flat().length >= 1)
      return { type: "layNew", melds: more.melds };
  }
  for (const id of rack) {
    const meldId = fitsTable(view, id);
    if (meldId !== null) return { type: "layoff", tile: id, meldId };
  }
  return { type: "discard", tile: discardChoice(view, rack) };
}
