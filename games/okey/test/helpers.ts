import type { Rng, SeatInfo } from "@magdurlar/game-engine";
import { SeededRng } from "@magdurlar/game-engine/testing";
import { TILE_COUNT } from "@magdurlar/shared/games/okey";

/** Tile id for colour (0 sarı, 1 mavi, 2 siyah, 3 kırmızı), number 1–13 and copy 0/1. */
export function tile(color: number, n: number, copy = 0): number {
  return color * 26 + copy * 13 + (n - 1);
}
export const Y = 0;
export const B = 1;
export const K = 2;
export const R = 3;
export const FALSE_JOKER = 104;

export const SEATS: SeatInfo[] = [0, 1, 2, 3].map((seat) => ({ seat, team: null }));
export const PAIR_SEATS: SeatInfo[] = [0, 1, 2, 3].map((seat) => ({ seat, team: seat % 2 }));

/** Deterministic Rng: identity shuffle and scripted int() answers (then 0). */
export function scriptedRng(ints: number[]): Rng {
  const queue = [...ints];
  return {
    kind: "seeded",
    int: (max: number) => {
      const v = queue.shift() ?? 0;
      if (v >= max) throw new Error("scripted int out of range");
      return v;
    },
    shuffle: <T>(items: readonly T[]) => [...items],
  };
}

export function rng(seed: number): SeededRng {
  return new SeededRng(seed);
}

/** All tiles held anywhere: every tile id must appear exactly once. */
export function assertConservation(parts: number[][]): void {
  const all = parts.flat();
  if (all.length !== TILE_COUNT) throw new Error(`expected ${TILE_COUNT} tiles, found ${all.length}`);
  if (new Set(all).size !== TILE_COUNT) throw new Error("a tile appears twice");
}

/**
 * Shuffles the hidden tiles of every seat except `keep` together with the stock, keeping all sizes.
 * Used by non-interference tests.
 */
export function permuteHidden<S extends { racks: number[][]; stock: number[] }>(
  state: S,
  keep: number | null,
  seed: number,
): S {
  const copy = JSON.parse(JSON.stringify(state)) as S;
  const hiddenSeats = copy.racks.map((_, s) => s).filter((s) => s !== keep);
  const pool = [...hiddenSeats.flatMap((s) => copy.racks[s] as number[]), ...copy.stock];
  const shuffled = new SeededRng(seed).shuffle(pool);
  let cursor = 0;
  for (const s of hiddenSeats) {
    const size = (copy.racks[s] as number[]).length;
    copy.racks[s] = shuffled.slice(cursor, cursor + size);
    cursor += size;
  }
  copy.stock = shuffled.slice(cursor);
  return copy;
}
