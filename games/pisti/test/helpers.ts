import type { Rng } from "@magdurlar/game-engine";
import { SeededRng } from "@magdurlar/game-engine/testing";
import { type CardCode, standardDeck } from "@magdurlar/shared/games/cards";
import { type PistiConfig, type PistiState, pistiGame } from "../src/index.ts";

export const seatsOf = (n: number) => Array.from({ length: n }, (_, seat) => ({ seat, team: null }));

/** Rng whose shuffle returns a fixed order; int() comes from a queue, then from a seeded fallback. */
export class FixedRng implements Rng {
  readonly kind = "seeded" as const;
  private readonly fallback = new SeededRng(99);
  constructor(
    private readonly order: readonly CardCode[],
    private readonly ints: number[] = [],
  ) {}
  int(maxExclusive: number): number {
    const next = this.ints.shift();
    return next === undefined ? this.fallback.int(maxExclusive) : next % maxExclusive;
  }
  shuffle<T>(items: readonly T[]): T[] {
    if (items.length !== this.order.length) return this.fallback.shuffle(items);
    return [...this.order] as unknown as T[];
  }
}

export function config(partial: Partial<PistiConfig> = {}): PistiConfig {
  return pistiGame.configSchema.parse(partial);
}

/**
 * Hand-constructed state. Unspecified hands are empty; per-side arrays are sized from the seats.
 * Cards are not required to add up to 52 unless the test checks conservation.
 */
export function makeState(over: Partial<PistiState> & { seatCount?: number; partners?: boolean } = {}): PistiState {
  const seatCount = over.seatCount ?? 2;
  const partners = over.partners ?? false;
  const sideOfSeat =
    over.sideOfSeat ?? Array.from({ length: seatCount }, (_, s) => (partners && seatCount === 4 ? s % 2 : s));
  const sides = Math.max(...sideOfSeat) + 1;
  return {
    phase: "playing",
    seatCount,
    partners: partners && seatCount === 4,
    targetScore: 101,
    sideOfSeat,
    dealer: seatCount - 1,
    turn: 0,
    handNumber: 1,
    stock: [],
    hands: Array.from({ length: seatCount }, () => []),
    pile: [],
    faceDown: 0,
    captured: Array.from({ length: sides }, () => []),
    pistis: Array.from({ length: sides }, () => ({ normal: 0, vale: 0 })),
    scores: Array.from({ length: sides }, () => 0),
    lastCapturer: null,
    lastCapture: null,
    lastHand: null,
    ...over,
  };
}

export function play(state: PistiState, seat: number, card: CardCode, rng: Rng = new SeededRng(1)) {
  const check = pistiGame.validate(state, seat, { type: "play", card });
  if (!check.ok) throw new Error(`rejected: ${check.message}`);
  return pistiGame.apply(structuredClone(state), seat, { type: "play", card }, { rng });
}

export function allCards(state: PistiState): CardCode[] {
  return [...state.stock, ...state.hands.flat(), ...state.pile, ...state.captured.flat()];
}

/** Invariants that hold after every transition of a real game. */
export function checkInvariants(state: PistiState): void {
  const cards = allCards(state);
  if (cards.length !== 52 || new Set(cards).size !== 52) throw new Error("52-card conservation broken");
  const deck = new Set(standardDeck());
  for (const c of cards) if (!deck.has(c)) throw new Error(`unknown card ${c}`);
  if (state.faceDown < 0 || state.faceDown > state.pile.length) throw new Error("faceDown out of range");
  if (state.faceDown !== 0 && state.faceDown !== 3) throw new Error("faceDown must be 0 or 3");
  if (state.turn < 0 || state.turn >= state.seatCount) throw new Error("turn out of range");
  if (state.phase === "playing") {
    const counts = state.hands.map((h) => h.length);
    if (counts.every((c) => c === 0)) throw new Error("all hands empty while playing");
    if (Math.max(...counts) - Math.min(...counts) > 1) throw new Error("hand sizes drifted");
  }
}
