/**
 * Pure search helpers over a rack: finding an Okey finish and scoring tiles for a simple discard
 * heuristic. Used by the directed test strategies; not needed by the rules themselves.
 */
import { analyzePair, effectiveFace, isWild, type TileFace } from "@magdurlar/shared/games/okey";

function faceKey(face: TileFace): number {
  return face.color * 16 + face.n;
}

/** Partitions `tiles` into runs and sets (each 3+ tiles), or returns null. */
export function findMeldPartition(tiles: readonly number[], okey: TileFace): number[][] | null {
  const wilds = tiles.filter((t) => isWild(t, okey));
  const fixed = tiles
    .filter((t) => !isWild(t, okey))
    .map((t) => ({ t, face: effectiveFace(t, okey) as TileFace }))
    .sort((a, b) => faceKey(a.face) - faceKey(b.face) || a.t - b.t);
  return partition(fixed, wilds);
}

type Fixed = { t: number; face: TileFace };

function partition(fixed: readonly Fixed[], wilds: readonly number[]): number[][] | null {
  const head = fixed[0];
  if (!head) return wilds.length === 0 ? [] : wilds.length >= 3 ? [[...wilds]] : null;
  const rest = fixed.slice(1);
  for (const candidate of candidates(head, rest, wilds)) {
    const remaining = rest.filter((f) => !candidate.used.has(f.t));
    const sub = partition(remaining, wilds.slice(candidate.wilds));
    if (sub) return [candidate.tiles, ...sub];
  }
  return null;
}

interface Candidate {
  tiles: number[];
  used: Set<number>;
  wilds: number;
}

function* candidates(head: Fixed, rest: readonly Fixed[], wilds: readonly number[]): Generator<Candidate> {
  // Sets: same number, other colours (one tile per colour), filled with wilds, 3–4 tiles.
  const others: Fixed[] = [];
  for (const f of rest) {
    if (
      f.face.n === head.face.n &&
      f.face.color !== head.face.color &&
      !others.some((o) => o.face.color === f.face.color)
    ) {
      others.push(f);
    }
  }
  for (let mask = 0; mask < 1 << others.length; mask++) {
    const picked = others.filter((_, i) => mask & (1 << i));
    for (let w = 0; w <= Math.min(wilds.length, 3 - picked.length); w++) {
      const size = 1 + picked.length + w;
      if (size < 3 || size > 4) continue;
      yield {
        tiles: [head.t, ...picked.map((p) => p.t), ...wilds.slice(0, w)],
        used: new Set(picked.map((p) => p.t)),
        wilds: w,
      };
    }
  }
  // Runs containing the head tile at position n (or 14 for a 1 after 13).
  const positions = head.face.n === 1 ? [1, 14] : [head.face.n];
  for (const p of positions) {
    for (let start = Math.max(1, p - 13); start <= p; start++) {
      for (let end = Math.max(p, start + 2); end <= Math.min(14, start + 13); end++) {
        const tiles: number[] = [];
        const used = new Set<number>();
        let wildCount = 0;
        let possible = true;
        for (let q = start; q <= end && possible; q++) {
          if (q === p) {
            tiles.push(head.t);
            continue;
          }
          const n = q === 14 ? 1 : q;
          const match = rest.find((f) => !used.has(f.t) && f.face.color === head.face.color && f.face.n === n);
          if (match) {
            used.add(match.t);
            tiles.push(match.t);
          } else if (wildCount < wilds.length) {
            tiles.push(wilds[wildCount++] as number);
          } else possible = false;
        }
        if (possible) yield { tiles, used, wilds: wildCount };
      }
    }
  }
}

/** Seven pairs from 14 tiles (wilds pair with anything), or null. */
export function findSevenPairs(tiles: readonly number[], okey: TileFace): number[][] | null {
  if (tiles.length !== 14) return null;
  const wilds = tiles.filter((t) => isWild(t, okey));
  const byFace = new Map<number, number[]>();
  for (const t of tiles) {
    if (isWild(t, okey)) continue;
    const key = faceKey(effectiveFace(t, okey) as TileFace);
    byFace.set(key, [...(byFace.get(key) ?? []), t]);
  }
  const pairs: number[][] = [];
  const singles: number[] = [];
  for (const group of byFace.values()) {
    for (let i = 0; i + 1 < group.length; i += 2) pairs.push([group[i] as number, group[i + 1] as number]);
    if (group.length % 2 === 1) singles.push(group[group.length - 1] as number);
  }
  if (singles.length > wilds.length) return null;
  const spare = [...wilds];
  for (const s of singles) pairs.push([s, spare.pop() as number]);
  while (spare.length >= 2) pairs.push([spare.pop() as number, spare.pop() as number]);
  return pairs.length === 7 && pairs.every((p) => analyzePair(p, okey)) ? pairs : null;
}

/** Cheap necessary condition: could `t` be part of some run or set built from `rack`? */
function canJoinMeld(t: number, rack: readonly number[], okey: TileFace): boolean {
  const face = effectiveFace(t, okey);
  if (!face) return true;
  const wilds = rack.filter((x) => isWild(x, okey)).length;
  const faces = rack.filter((x) => x !== t).map((x) => effectiveFace(x, okey));
  const setColors = new Set(faces.filter((f) => f && f.n === face.n && f.color !== face.color).map((f) => f?.color));
  if (setColors.size + wilds >= 2) return true;
  const has = (n: number) => faces.some((f) => f && f.color === face.color && f.n === (n === 14 ? 1 : n));
  for (const p of face.n === 1 ? [1, 14] : [face.n]) {
    for (let s = Math.max(1, p - 2); s <= Math.min(p, 12); s++) {
      let missing = 0;
      for (let q = s; q < s + 3; q++) if (q !== p && !has(q)) missing++;
      if (missing <= wilds) return true;
    }
  }
  return false;
}

/** A finishing move for a 15-tile Okey rack: which tile to discard and how to group the other 14. */
export function findOkeyFinish(
  rack: readonly number[],
  okey: TileFace,
): { discard: number; groups: number[][]; how: "melds" | "pairs" } | null {
  if (rack.length !== 15) return null;
  const tried = new Set<number>();
  // Tiles that fit no run or set at all must be the discard; two or more rule out a meld finish.
  const loners = rack.filter((t) => !canJoinMeld(t, rack, okey));
  // Try non-wild discards first, then wild ones (an okey discard doubles the finish).
  const order = [...rack].sort((a, b) => Number(isWild(a, okey)) - Number(isWild(b, okey)));
  for (const discard of order) {
    const face = effectiveFace(discard, okey);
    const key = face ? faceKey(face) : -1;
    if (tried.has(key)) continue;
    tried.add(key);
    const remaining = rack.filter((t) => t !== discard);
    const meldsPossible = loners.length === 0 || (loners.length === 1 && loners[0] === discard);
    const melds = meldsPossible ? findMeldPartition(remaining, okey) : null;
    if (melds) return { discard, groups: melds, how: "melds" };
    const pairs = findSevenPairs(remaining, okey);
    if (pairs) return { discard, groups: pairs, how: "pairs" };
  }
  return null;
}

/** How useful `tile` is next to the other tiles (neighbours in runs, partners in sets, twins for pairs). */
export function tileUsefulness(tile: number, others: readonly number[], okey: TileFace): number {
  const face = effectiveFace(tile, okey);
  if (!face) return 100;
  let score = 0;
  const setColors = new Set<number>();
  for (const other of others) {
    if (other === tile) continue;
    const o = effectiveFace(other, okey);
    if (!o) continue;
    if (o.color === face.color) {
      let d = Math.abs(o.n - face.n);
      // A 1 also sits after 13 (12-13-1).
      if ((o.n === 1 || face.n === 1) && d >= 11) d = 14 - Math.max(o.n, face.n);
      if (d === 0) score += 1;
      else if (d === 1) score += 3;
      else if (d === 2) score += 1;
    } else if (o.n === face.n) setColors.add(o.color);
  }
  return score + setColors.size * 2.5;
}

/** The least useful non-wild tile of a rack (deterministic: ties go to the lower id). */
export function leastUsefulTile(rack: readonly number[], okey: TileFace): number {
  let best = rack[0] as number;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const tile of rack) {
    const score = tileUsefulness(tile, rack, okey);
    if (score < bestScore || (score === bestScore && tile < best)) {
      best = tile;
      bestScore = score;
    }
  }
  return best;
}
