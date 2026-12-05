/**
 * Pişti view, action and config contracts (browser-safe). The server's projections return exactly these
 * types; the web board narrows `message.view` with `isPistiView`.
 */
import type { CardCode } from "./cards.ts";

export const PISTI_TARGET_SCORES = [51, 101, 151] as const;
export type PistiTargetScore = (typeof PISTI_TARGET_SCORES)[number];

/** Room-creation options. Every key is optional; the server fills defaults (partners true, target 101). */
export interface PistiConfigInput {
  partners?: boolean;
  targetScore?: PistiTargetScore;
}

export interface PistiPlayAction {
  type: "play";
  card: CardCode;
}
export type PistiAction = PistiPlayAction;

/** Pişti counts of one side in the current hand. */
export interface PistiCounts {
  /** Ordinary pişti (10 points each). */
  normal: number;
  /** Vale on a lone Vale (20 points each). */
  vale: number;
}

/**
 * Points one side earned in a finished hand. Card points are given only as a subtotal (As, Vale, ♣2, ♦10)
 * so the breakdown never tells which side holds a specific card (e.g. a face-down ♣2).
 */
export interface PistiHandBreakdown {
  cards: number;
  /** As 1 each, Vale 1 each, Sinek 2 (♣2) 2, Karo 10 (♦10) 3. */
  cardPoints: number;
  /** 3 for the unique card majority, else 0. */
  majority: number;
  /** 10 per pişti. */
  pisti: number;
  /** 20 per Vale piştisi. */
  valePisti: number;
  total: number;
}

export interface PistiLastHand {
  handNumber: number;
  /** Indexed by side. */
  sides: PistiHandBreakdown[];
}

export interface PistiLastCapture {
  seat: number;
  /** 0 for a plain capture, 10 for a pişti, 20 for a Vale piştisi. */
  pisti: 0 | 10 | 20;
}

/** Public information, identical for every seat and spectators. Per-side arrays are indexed by side. */
export interface PistiSpectatorView {
  phase: "playing" | "complete";
  seatCount: number;
  /** True only for 4 players with partners: seats 0 & 2 vs 1 & 3. */
  partners: boolean;
  /** Side index of each seat (seat % 2 with partners, else the seat itself). */
  sideOfSeat: number[];
  targetScore: PistiTargetScore;
  dealer: number;
  /** Seat to play, or null when the game is over. */
  turn: number | null;
  handNumber: number;
  /** Face-up top card of the pile, or null when the pile is empty. */
  tableTop: CardCode | null;
  /** Total cards in the pile, including face-down ones. */
  tableCount: number;
  /** Face-down opening cards still in the pile (never revealed). */
  faceDownCount: number;
  stockCount: number;
  /** Indexed by seat. */
  handCounts: number[];
  capturedCounts: number[];
  pistis: PistiCounts[];
  scores: number[];
  lastHand: PistiLastHand | null;
  /** The capture made by the most recent play, or null if that play did not capture. */
  lastCapture: PistiLastCapture | null;
}

export interface PistiPlayerView extends PistiSpectatorView {
  seat: number;
  /** This seat's own cards, sorted by suit then rank. */
  hand: CardCode[];
}

export type PistiView = PistiPlayerView | PistiSpectatorView;

export function isPistiView(view: unknown): view is PistiView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  return (
    (v.phase === "playing" || v.phase === "complete") &&
    typeof v.seatCount === "number" &&
    typeof v.tableCount === "number" &&
    typeof v.faceDownCount === "number" &&
    Array.isArray(v.handCounts) &&
    Array.isArray(v.scores) &&
    Array.isArray(v.pistis) &&
    Array.isArray(v.sideOfSeat)
  );
}

export function isPistiPlayerView(view: PistiView): view is PistiPlayerView {
  return "hand" in view && Array.isArray(view.hand) && "seat" in view && typeof view.seat === "number";
}
