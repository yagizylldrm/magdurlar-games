/**
 * Browser-safe contract for İhaleli and Eşli Batak (ids `ihaleli-batak`, `esli-batak`): action, config and
 * projection types plus pure helpers. Nothing secret and no engine imports.
 */
import type { CardCode, Suit } from "./cards.ts";

export type BatakVariant = "ihaleli" | "esli";

export const BATAK_MAX_BID = 13;
export const BATAK_HAND_OPTIONS = [4, 8, 12] as const;
export type BatakHands = (typeof BATAK_HAND_OPTIONS)[number];
export const BATAK_DEFAULT_HANDS: BatakHands = 8;

/** Lowest allowed bid per variant (the highest is always 13). */
export const BATAK_MIN_BID: Readonly<Record<BatakVariant, number>> = { ihaleli: 5, esli: 7 };

export function batakVariantOf(gameId: string): BatakVariant | null {
  if (gameId === "ihaleli-batak") return "ihaleli";
  if (gameId === "esli-batak") return "esli";
  return null;
}

export interface BatakConfig {
  hands: BatakHands;
}

export type BatakAction =
  | { type: "bid"; amount: number }
  | { type: "pass" }
  | { type: "trump"; suit: Suit }
  | { type: "play"; card: CardCode };

export type BatakPhase = "bidding" | "trump" | "playing" | "handOver" | "complete";

export interface BatakTrickCard {
  seat: number;
  card: CardCode;
}

export interface BatakHandResult {
  hand: number;
  dealer: number;
  contract: { seat: number; bid: number };
  trump: Suit;
  tricks: number[];
  /** Whether the bidding side took at least the bid. */
  made: boolean;
  /** Score change per seat for this hand. */
  points: number[];
}

interface BatakPublicView {
  variant: BatakVariant;
  dealer: number;
  phase: BatakPhase;
  /** Seat expected to act now, or null when the game is over. */
  turn: number | null;
  minBid: number;
  auction: {
    activeSeat: number | null;
    highestBid: number | null;
    highestSeat: number | null;
    passed: number[];
  } | null;
  contract: { seat: number; bid: number } | null;
  trump: Suit | null;
  trumpBroken: boolean;
  trick: BatakTrickCard[];
  /** Seat that led (or will lead) the current trick. */
  leadSeat: number | null;
  lastTrick: { cards: BatakTrickCard[]; winner: number } | null;
  tricksWon: number[];
  handCounts: number[];
  scores: number[];
  teams: (number | null)[];
  teamScores: Record<number, number> | null;
  handResults: BatakHandResult[];
  handNumber: number;
  hands: number;
}

export interface BatakPlayerView extends BatakPublicView {
  seat: number;
  hand: CardCode[];
  /** Cards the rules allow right now (a hint; the server re-validates every action). */
  legalCards: CardCode[];
}

export type BatakSpectatorView = BatakPublicView;
export type BatakView = BatakPlayerView | BatakSpectatorView;

export function isBatakView(view: unknown): view is BatakView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  return (
    (v.variant === "ihaleli" || v.variant === "esli") &&
    typeof v.phase === "string" &&
    Array.isArray(v.handCounts) &&
    Array.isArray(v.scores) &&
    Array.isArray(v.trick)
  );
}

export function isBatakPlayerView(view: BatakView): view is BatakPlayerView {
  return "hand" in view && Array.isArray(view.hand);
}

/** Lowest bid a seat may place now: the variant minimum, or one above the current highest bid. */
export function nextMinBid(view: Pick<BatakPublicView, "minBid" | "auction">): number {
  const highest = view.auction?.highestBid ?? null;
  return highest === null ? view.minBid : Math.max(view.minBid, highest + 1);
}

/** True when the active bidder may not pass (last seat standing with no bid yet). */
export function mustBid(view: Pick<BatakPublicView, "auction">): boolean {
  const a = view.auction;
  return a !== null && a.highestBid === null && a.passed.length >= 3;
}
