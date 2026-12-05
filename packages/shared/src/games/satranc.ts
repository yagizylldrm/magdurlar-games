/**
 * Satranç (chess) view and action contracts, shared by the server rules and the web board.
 * Browser-safe: types and pure helpers only. Chess is a perfect-information game, so the view
 * holds nothing secret.
 *
 * Board indexing: index = rank * 8 + file, with 0 = a1, 7 = h1, 56 = a8, 63 = h8.
 */

/** FEN piece letter: upper case for White, lower case for Black. */
export type SatrancPiece = "P" | "N" | "B" | "R" | "Q" | "K" | "p" | "n" | "b" | "r" | "q" | "k";
export type SatrancColor = "w" | "b";
export type SatrancPromotion = "q" | "r" | "b" | "n";
/** Algebraic square name, "a1" … "h8". */
export type SatrancSquare = string;

export const SATRANC_FILES = "abcdefgh";
export const SATRANC_PROMOTIONS: readonly SatrancPromotion[] = ["q", "r", "b", "n"];

export type SatrancResultReason =
  | "checkmate"
  | "resign"
  | "stalemate"
  | "repetition"
  | "fifty"
  | "material"
  | "agreement";

export interface SatrancResult {
  /** Winning seat, or null for a draw. */
  winner: number | null;
  reason: SatrancResultReason;
}

export interface SatrancMove {
  from: SatrancSquare;
  to: SatrancSquare;
  promotion?: SatrancPromotion;
}

export interface SatrancHistoryEntry {
  san: string;
  from: SatrancSquare;
  to: SatrancSquare;
}

/** Public view: identical for both players and spectators. */
export interface SatrancPublicView {
  /** Seat that plays White. */
  white: number;
  fen: string;
  /** 64 squares, index 0 = a1 (see module comment). */
  board: (SatrancPiece | null)[];
  turn: SatrancColor;
  /** Legal moves of the side to move (empty once the game is over). */
  legalMoves: SatrancMove[];
  /** True when the side to move is in check. */
  check: boolean;
  history: SatrancHistoryEntry[];
  lastMove: { from: SatrancSquare; to: SatrancSquare } | null;
  /** Seat with a pending draw offer, or null. */
  drawOffer: number | null;
  result: SatrancResult | null;
}

export interface SatrancPlayerView extends SatrancPublicView {
  seat: number;
}

export type SatrancSpectatorView = SatrancPublicView;

export type SatrancAction =
  | { type: "move"; from: SatrancSquare; to: SatrancSquare; promotion?: SatrancPromotion }
  | { type: "resign" }
  | { type: "offerDraw" }
  | { type: "respondDraw"; accept: boolean };

/** Satranç has no room options. */
export type SatrancConfigInput = Record<string, never>;

export function squareName(index: number): SatrancSquare {
  return `${SATRANC_FILES[index & 7]}${(index >> 3) + 1}`;
}

/** Board index of a square name, or -1 when it is not a square. */
export function squareIndex(name: string): number {
  if (!/^[a-h][1-8]$/.test(name)) return -1;
  return (Number(name[1]) - 1) * 8 + SATRANC_FILES.indexOf(name[0] as string);
}

export function pieceColor(piece: SatrancPiece): SatrancColor {
  return piece === piece.toUpperCase() ? "w" : "b";
}

/** Seat whose colour is to move. */
export function seatOfColor(white: number, color: SatrancColor): number {
  return color === "w" ? white : 1 - white;
}

const PIECE_NAMES: Record<string, string> = { p: "piyon", n: "at", b: "fil", r: "kale", q: "vezir", k: "şah" };

/** Turkish piece name, e.g. "beyaz at". */
export function pieceLabel(piece: SatrancPiece): string {
  return `${pieceColor(piece) === "w" ? "beyaz" : "siyah"} ${PIECE_NAMES[piece.toLowerCase()] ?? ""}`;
}

export function promotionLabel(promotion: SatrancPromotion): string {
  return PIECE_NAMES[promotion] ?? promotion;
}

export const RESULT_LABELS: Record<SatrancResultReason, string> = {
  checkmate: "Şah mat",
  resign: "Terk",
  stalemate: "Pat",
  repetition: "Üç kez tekrar",
  fifty: "50 hamle kuralı",
  material: "Yetersiz materyal",
  agreement: "Anlaşmalı beraberlik",
};

const PIECES = new Set(["P", "N", "B", "R", "Q", "K", "p", "n", "b", "r", "q", "k"]);

/** Runtime type guard for the projection a board receives. */
export function isSatrancView(view: unknown): view is SatrancPublicView & { seat?: number } {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  return (
    typeof v.white === "number" &&
    typeof v.fen === "string" &&
    (v.turn === "w" || v.turn === "b") &&
    Array.isArray(v.board) &&
    v.board.length === 64 &&
    v.board.every((p) => p === null || (typeof p === "string" && PIECES.has(p))) &&
    Array.isArray(v.legalMoves) &&
    Array.isArray(v.history) &&
    typeof v.check === "boolean"
  );
}
