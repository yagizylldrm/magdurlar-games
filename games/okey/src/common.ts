import type { Rng } from "@magdurlar/game-engine";
import { isFalseJoker, okeyFromIndicator, TILE_COUNT, type TileFace, tileFace } from "@magdurlar/shared/games/okey";

export const SEAT_COUNT = 4;

export interface Deal {
  indicator: number;
  okey: TileFace;
  racks: number[][];
  stock: number[];
}

/**
 * Shuffles the 106 tiles, draws the indicator at random (redrawing while it is a false joker) and deals
 * `base + 1` tiles to the seat after the dealer and `base` to the others. The rest is the closed stock.
 */
export function dealTiles(rng: Rng, dealer: number, seatCount: number, base: number): Deal {
  const tiles = rng.shuffle(Array.from({ length: TILE_COUNT }, (_, i) => i));
  let index = rng.int(tiles.length);
  while (isFalseJoker(tiles[index] as number)) index = rng.int(tiles.length);
  const [indicator] = tiles.splice(index, 1) as [number];
  const face = tileFace(indicator);
  if (!face) throw new Error("indicator must be a real tile");
  const first = (dealer + 1) % seatCount;
  const racks: number[][] = Array.from({ length: seatCount }, () => []);
  let cursor = 0;
  for (let i = 0; i < seatCount; i++) {
    const seat = (first + i) % seatCount;
    const size = seat === first ? base + 1 : base;
    racks[seat] = tiles.slice(cursor, cursor + size);
    cursor += size;
  }
  return { indicator, okey: okeyFromIndicator(face), racks, stock: tiles.slice(cursor) };
}

/** The rack without `tiles`, or null if a tile is missing or listed twice. */
export function without(rack: readonly number[], tiles: readonly number[]): number[] | null {
  const remove = new Set(tiles);
  if (remove.size !== tiles.length) return null;
  for (const tile of remove) if (!rack.includes(tile)) return null;
  return rack.filter((tile) => !remove.has(tile));
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
