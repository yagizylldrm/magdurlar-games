/**
 * Browser-safe view and action contracts for Türk Daması (`dama`). Types and pure helpers only:
 * Dama is a perfect-information game, so nothing here is secret.
 *
 * Squares are integers 0..63: `index = rank * 8 + file`, with rank 0 = rank 1 (White's home side) and
 * file 0 = file "a".
 */

export type DamaColor = "white" | "black";

export interface DamaPiece {
  color: DamaColor;
  king: boolean;
}

/** Board square index 0..63 (`rank * 8 + file`). */
export type DamaSquare = number;

export interface DamaLegalMove {
  /** Start square followed by every landing square. */
  path: DamaSquare[];
  /** Number of pieces this move captures (0 for a quiet move). */
  captures: number;
}

export interface DamaLastMove {
  path: DamaSquare[];
  /** Squares of the pieces captured by the move, in capture order. */
  captured: DamaSquare[];
}

export type DamaResultReason =
  | "noPieces" // the loser has no pieces left
  | "noMoves" // the loser, to move, has no legal move
  | "resign"
  | "agreement" // draw by agreement
  | "kingVsKing" // automatic draw: one king each
  | "quietMoves"; // automatic draw: 100 plies without progress

export interface DamaResult {
  /** Winning seat, or null for a draw. */
  winner: number | null;
  reason: DamaResultReason;
}

/** Public view; identical for players and spectators. */
export interface DamaSpectatorView {
  /** Seat playing White (White moves first). */
  white: number;
  /** 64 entries indexed by square. */
  board: (DamaPiece | null)[];
  /** Seat to move. */
  turn: number;
  /** Every legal move of the side to move (maximum-capture rule applied); empty once the game is over. */
  legalMoves: DamaLegalMove[];
  lastMove: DamaLastMove | null;
  /** Seat with a pending draw offer, or null. */
  drawOffer: number | null;
  /** Consecutive plies without a capture or forward man move. */
  quietPlies: number;
  result: DamaResult | null;
}

export interface DamaPlayerView extends DamaSpectatorView {
  seat: number;
}

export type DamaActionInput =
  | { type: "move"; path: DamaSquare[] }
  | { type: "resign" }
  | { type: "offerDraw" }
  | { type: "respondDraw"; accept: boolean };

/** Dama has no room options. */
export type DamaConfigInput = Record<string, never>;

export const DAMA_SIZE = 8;
export const DAMA_SQUARES = DAMA_SIZE * DAMA_SIZE;
/** Plies without progress that end the game in a draw (50 moves per side). */
export const DAMA_QUIET_PLY_LIMIT = 100;

const FILES = "abcdefgh";

export function damaSquare(file: number, rank: number): DamaSquare {
  return rank * DAMA_SIZE + file;
}

export function damaFile(square: DamaSquare): number {
  return square % DAMA_SIZE;
}

export function damaRank(square: DamaSquare): number {
  return Math.floor(square / DAMA_SIZE);
}

/** Algebraic name, e.g. 0 → "a1", 63 → "h8". */
export function damaSquareName(square: DamaSquare): string {
  return `${FILES[damaFile(square)] ?? "?"}${damaRank(square) + 1}`;
}

/** Parses "a1".."h8" into a square index, or null. */
export function parseDamaSquare(name: string): DamaSquare | null {
  const match = /^([a-h])([1-8])$/.exec(name);
  if (!match) return null;
  return damaSquare(FILES.indexOf(match[1] as string), Number(match[2]) - 1);
}

/**
 * Squares of the pieces a path jumps over on `board` (before the move), in order. Captured pieces are
 * removed immediately, so a later segment may cross an earlier capture square. Pure helper for highlighting.
 */
export function damaCapturedSquares(board: readonly (DamaPiece | null)[], path: readonly DamaSquare[]): DamaSquare[] {
  const work = board.slice();
  const start = path[0];
  if (start === undefined) return [];
  work[start] = null;
  const captured: DamaSquare[] = [];
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1] as DamaSquare;
    const to = path[i] as DamaSquare;
    const dr = Math.sign(damaRank(to) - damaRank(from));
    const df = Math.sign(damaFile(to) - damaFile(from));
    if ((dr !== 0 && df !== 0) || (dr === 0 && df === 0)) return captured;
    let r = damaRank(from) + dr;
    let f = damaFile(from) + df;
    while (damaSquare(f, r) !== to) {
      const sq = damaSquare(f, r);
      if (work[sq]) {
        captured.push(sq);
        work[sq] = null;
      }
      r += dr;
      f += df;
    }
  }
  return captured;
}
