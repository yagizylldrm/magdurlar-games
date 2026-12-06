/**
 * In-house chess core: board representation, legal move generation, FEN, SAN, repetition keys and
 * insufficient-material detection. Pure functions over plain data; every function that "makes" a move
 * returns a new position and never mutates its input.
 *
 * Board indexing: index = rank * 8 + file, 0 = a1, 63 = h8.
 */
import type { SatrancColor, SatrancPiece, SatrancPromotion } from "@magdurlar/shared/games/satranc";
import { SATRANC_FILES, squareName } from "@magdurlar/shared/games/satranc";

export type Piece = SatrancPiece;
export type Color = SatrancColor;
export type Promotion = SatrancPromotion;

export interface Position {
  board: (Piece | null)[];
  turn: Color;
  /** Castling rights as in FEN ("KQkq" subset, or "" for none). */
  castling: string;
  /** En passant target square after a double pawn push (raw, as in FEN), or null. */
  ep: number | null;
  halfmove: number;
  fullmove: number;
}

export interface Move {
  from: number;
  to: number;
  piece: Piece;
  captured: Piece | null;
  promotion?: Promotion;
  enPassant?: true;
  castle?: "K" | "Q";
  double?: true;
}

const fileOf = (sq: number) => sq & 7;
const rankOf = (sq: number) => sq >> 3;
const colorOf = (p: Piece): Color => (p === p.toUpperCase() ? "w" : "b");
const typeOf = (p: Piece) => p.toLowerCase();
const opposite = (c: Color): Color => (c === "w" ? "b" : "w");

const KNIGHT_STEPS: [number, number][] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
const KING_STEPS: [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
const ROOK_DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const BISHOP_DIRS: [number, number][] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function offset(sq: number, df: number, dr: number): number {
  const f = fileOf(sq) + df;
  const r = rankOf(sq) + dr;
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f;
}

function pieceOf(color: Color, type: string): Piece {
  return (color === "w" ? type.toUpperCase() : type) as Piece;
}

/** True when `sq` is attacked by any piece of colour `by`. */
export function isAttacked(board: readonly (Piece | null)[], sq: number, by: Color): boolean {
  // Pawns attack diagonally forward (from their side's perspective).
  const pawnDir = by === "w" ? -1 : 1;
  for (const df of [-1, 1]) {
    const from = offset(sq, df, pawnDir);
    if (from >= 0 && board[from] === pieceOf(by, "p")) return true;
  }
  for (const [df, dr] of KNIGHT_STEPS) {
    const from = offset(sq, df, dr);
    if (from >= 0 && board[from] === pieceOf(by, "n")) return true;
  }
  for (const [df, dr] of KING_STEPS) {
    const from = offset(sq, df, dr);
    if (from >= 0 && board[from] === pieceOf(by, "k")) return true;
  }
  const slide = (dirs: [number, number][], types: string[]) => {
    for (const [df, dr] of dirs) {
      let cur = offset(sq, df, dr);
      while (cur >= 0) {
        const p = board[cur];
        if (p) {
          if (colorOf(p) === by && types.includes(typeOf(p))) return true;
          break;
        }
        cur = offset(cur, df, dr);
      }
    }
    return false;
  };
  return slide(ROOK_DIRS, ["r", "q"]) || slide(BISHOP_DIRS, ["b", "q"]);
}

export function kingSquare(board: readonly (Piece | null)[], color: Color): number {
  return board.indexOf(pieceOf(color, "k"));
}

export function inCheck(pos: Position, color: Color = pos.turn): boolean {
  const k = kingSquare(pos.board, color);
  return k >= 0 && isAttacked(pos.board, k, opposite(color));
}

const PROMOTIONS: Promotion[] = ["q", "r", "b", "n"];

function pseudoMoves(pos: Position): Move[] {
  const moves: Move[] = [];
  const { board, turn } = pos;
  const them = opposite(turn);
  const add = (from: number, to: number, extra: Partial<Move> = {}) => {
    moves.push({ from, to, piece: board[from] as Piece, captured: board[to] ?? null, ...extra });
  };
  for (let from = 0; from < 64; from++) {
    const p = board[from];
    if (!p || colorOf(p) !== turn) continue;
    const t = typeOf(p);
    if (t === "p") {
      const dir = turn === "w" ? 1 : -1;
      const startRank = turn === "w" ? 1 : 6;
      const lastRank = turn === "w" ? 7 : 0;
      const pushPawn = (to: number, extra: Partial<Move> = {}) => {
        if (rankOf(to) === lastRank) for (const promotion of PROMOTIONS) add(from, to, { ...extra, promotion });
        else add(from, to, extra);
      };
      const one = offset(from, 0, dir);
      if (one >= 0 && !board[one]) {
        pushPawn(one);
        const two = offset(from, 0, 2 * dir);
        if (rankOf(from) === startRank && two >= 0 && !board[two]) add(from, two, { double: true });
      }
      for (const df of [-1, 1]) {
        const to = offset(from, df, dir);
        if (to < 0) continue;
        const target = board[to];
        if (target && colorOf(target) === them) pushPawn(to);
        else if (!target && pos.ep === to) {
          moves.push({ from, to, piece: p, captured: pieceOf(them, "p"), enPassant: true });
        }
      }
      continue;
    }
    if (t === "n" || t === "k") {
      for (const [df, dr] of t === "n" ? KNIGHT_STEPS : KING_STEPS) {
        const to = offset(from, df, dr);
        if (to < 0) continue;
        const target = board[to];
        if (!target || colorOf(target) === them) add(from, to);
      }
      if (t === "k") addCastling(pos, from, moves);
      continue;
    }
    const dirs = t === "r" ? ROOK_DIRS : t === "b" ? BISHOP_DIRS : [...ROOK_DIRS, ...BISHOP_DIRS];
    for (const [df, dr] of dirs) {
      let to = offset(from, df, dr);
      while (to >= 0) {
        const target = board[to];
        if (target) {
          if (colorOf(target) === them) add(from, to);
          break;
        }
        add(from, to);
        to = offset(to, df, dr);
      }
    }
  }
  return moves;
}

/** Castling: rights held, rook present, path empty, king not in check and not passing through an attacked square. */
function addCastling(pos: Position, from: number, moves: Move[]): void {
  const { board, turn, castling } = pos;
  const home = turn === "w" ? 4 : 60;
  if (from !== home) return;
  const them = opposite(turn);
  const king = board[from] as Piece;
  const rook = pieceOf(turn, "r");
  const sides: ["K" | "Q", string, number, number[], number[]][] = [
    ["K", turn === "w" ? "K" : "k", home + 3, [home + 1, home + 2], [home + 1, home + 2]],
    ["Q", turn === "w" ? "Q" : "q", home - 4, [home - 1, home - 2, home - 3], [home - 1, home - 2]],
  ];
  let checked: boolean | null = null;
  for (const [side, right, rookSq, empty, safe] of sides) {
    if (!castling.includes(right) || board[rookSq] !== rook) continue;
    if (empty.some((sq) => board[sq])) continue;
    checked ??= isAttacked(board, from, them);
    if (checked) return;
    if (safe.some((sq) => isAttacked(board, sq, them))) continue;
    moves.push({ from, to: safe[1] as number, piece: king, captured: null, castle: side });
  }
}

const CORNER_RIGHTS: Record<number, string> = { 0: "Q", 7: "K", 56: "q", 63: "k" };

/** Returns the position after `move` (assumed pseudo-legal). Does not mutate `pos`. */
export function makeMove(pos: Position, move: Move): Position {
  const board = pos.board.slice();
  const t = typeOf(move.piece);
  board[move.from] = null;
  board[move.to] = move.promotion ? pieceOf(pos.turn, move.promotion) : move.piece;
  if (move.enPassant) board[move.to + (pos.turn === "w" ? -8 : 8)] = null;
  if (move.castle) {
    const home = move.from;
    const [rookFrom, rookTo] = move.castle === "K" ? [home + 3, home + 1] : [home - 4, home - 1];
    board[rookTo] = board[rookFrom] ?? null;
    board[rookFrom] = null;
  }
  let castling = pos.castling;
  if (t === "k") castling = castling.replace(pos.turn === "w" ? /[KQ]/g : /[kq]/g, "");
  for (const sq of [move.from, move.to]) {
    const right = CORNER_RIGHTS[sq];
    if (right) castling = castling.replace(right, "");
  }
  return {
    board,
    turn: opposite(pos.turn),
    castling,
    ep: move.double ? (move.from + move.to) / 2 : null,
    halfmove: t === "p" || move.captured ? 0 : pos.halfmove + 1,
    fullmove: pos.turn === "b" ? pos.fullmove + 1 : pos.fullmove,
  };
}

/** All legal moves of the side to move. */
export function legalMoves(pos: Position): Move[] {
  return pseudoMoves(pos).filter((m) => !inCheck(makeMove(pos, m), pos.turn));
}

/** Leaf-node count to `depth` plies (move generator verification). */
export function perft(pos: Position, depth: number): number {
  const moves = legalMoves(pos);
  if (depth <= 1) return depth === 1 ? moves.length : 1;
  let total = 0;
  for (const m of moves) total += perft(makeMove(pos, m), depth - 1);
  return total;
}

// ---------------------------------------------------------------------------
// FEN
// ---------------------------------------------------------------------------

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function placement(board: readonly (Piece | null)[]): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = "";
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = board[r * 8 + f];
      if (p) {
        if (empty) row += String(empty);
        empty = 0;
        row += p;
      } else empty++;
    }
    if (empty) row += String(empty);
    rows.push(row);
  }
  return rows.join("/");
}

/** Parses a FEN string (halfmove and fullmove fields optional). Throws on malformed input. */
export function parseFen(fen: string): Position {
  const [place, turn, castling, ep, half, full] = fen.trim().split(/\s+/);
  const rows = place?.split("/") ?? [];
  if (rows.length !== 8) throw new Error("invalid FEN placement");
  const board: (Piece | null)[] = Array.from({ length: 64 }, () => null);
  rows.forEach((row, i) => {
    const r = 7 - i;
    let f = 0;
    for (const ch of row) {
      if (/[1-8]/.test(ch)) f += Number(ch);
      else if (/^[pnbrqkPNBRQK]$/.test(ch)) {
        if (f > 7) throw new Error("invalid FEN row");
        board[r * 8 + f] = ch as Piece;
        f++;
      } else throw new Error("invalid FEN piece");
    }
    if (f !== 8) throw new Error("invalid FEN row length");
  });
  if (turn !== "w" && turn !== "b") throw new Error("invalid FEN side to move");
  if (castling === undefined || !/^(-|K?Q?k?q?)$/.test(castling)) throw new Error("invalid FEN castling");
  if (ep === undefined || !/^(-|[a-h][36])$/.test(ep)) throw new Error("invalid FEN en passant");
  for (const field of [half, full]) {
    if (field !== undefined && (!/^\d+$/.test(field) || !Number.isSafeInteger(Number(field)))) {
      throw new Error("invalid FEN move counter");
    }
  }
  if (board.filter((p) => p === "K").length !== 1 || board.filter((p) => p === "k").length !== 1) {
    throw new Error("invalid FEN kings");
  }
  const epSquare = ep === "-" ? null : (Number(ep[1]) - 1) * 8 + SATRANC_FILES.indexOf(ep[0] as string);
  if (epSquare !== null) {
    // The square must lie behind an enemy pawn that just made a double push, for the side to move.
    const dir = turn === "w" ? -8 : 8;
    const expectedRank = turn === "w" ? 5 : 2;
    const pawn = turn === "w" ? "p" : "P";
    if (
      rankOf(epSquare) !== expectedRank ||
      board[epSquare] !== null ||
      board[epSquare - dir] !== null ||
      board[epSquare + dir] !== pawn
    ) {
      throw new Error("invalid FEN en passant square");
    }
  }
  return {
    board,
    turn,
    castling: castling === "-" ? "" : castling,
    ep: epSquare,
    halfmove: half === undefined ? 0 : Number(half),
    fullmove: full === undefined ? 1 : Math.max(1, Number(full)),
  };
}

export function toFen(pos: Position): string {
  return [
    placement(pos.board),
    pos.turn,
    pos.castling || "-",
    pos.ep === null ? "-" : squareName(pos.ep),
    String(pos.halfmove),
    String(pos.fullmove),
  ].join(" ");
}

/**
 * Repetition key: placement + side to move + castling rights + en passant file, the last only when an
 * en passant capture is legally available to the side to move (FIDE Article 9.2).
 */
export function positionKey(pos: Position, moves: readonly Move[] = legalMoves(pos)): string {
  const epMove = moves.find((m) => m.enPassant);
  const ep = epMove ? (SATRANC_FILES[fileOf(epMove.to)] as string) : "-";
  return `${placement(pos.board)} ${pos.turn} ${pos.castling || "-"} ${ep}`;
}

/** Only the listed dead positions: K v K, K+B v K, K+N v K, K+B v K+B with same-coloured bishops. */
export function insufficientMaterial(board: readonly (Piece | null)[]): boolean {
  const others: { piece: Piece; sq: number }[] = [];
  board.forEach((p, sq) => {
    if (p && typeOf(p) !== "k") others.push({ piece: p, sq });
  });
  if (others.length === 0) return true;
  if (others.length === 1) return ["b", "n"].includes(typeOf((others[0] as { piece: Piece }).piece));
  if (others.length === 2) {
    const [a, b] = others as [{ piece: Piece; sq: number }, { piece: Piece; sq: number }];
    if (typeOf(a.piece) !== "b" || typeOf(b.piece) !== "b" || colorOf(a.piece) === colorOf(b.piece)) return false;
    const shade = (sq: number) => (fileOf(sq) + rankOf(sq)) % 2;
    return shade(a.sq) === shade(b.sq);
  }
  return false;
}

// ---------------------------------------------------------------------------
// SAN
// ---------------------------------------------------------------------------

/** Standard Algebraic Notation for a legal move in `pos` (`moves` = legal moves of `pos`). */
export function toSan(pos: Position, move: Move, moves: readonly Move[] = legalMoves(pos)): string {
  let san: string;
  if (move.castle) san = move.castle === "K" ? "O-O" : "O-O-O";
  else {
    const t = typeOf(move.piece);
    const dest = squareName(move.to);
    if (t === "p") {
      san = move.captured ? `${SATRANC_FILES[fileOf(move.from)]}x${dest}` : dest;
      if (move.promotion) san += `=${move.promotion.toUpperCase()}`;
    } else {
      const rivals = moves.filter(
        (m) => m.to === move.to && m.from !== move.from && m.piece === move.piece && !m.castle,
      );
      let disambiguation = "";
      if (rivals.length > 0) {
        const sameFile = rivals.some((m) => fileOf(m.from) === fileOf(move.from));
        const sameRank = rivals.some((m) => rankOf(m.from) === rankOf(move.from));
        if (!sameFile) disambiguation = SATRANC_FILES[fileOf(move.from)] as string;
        else if (!sameRank) disambiguation = String(rankOf(move.from) + 1);
        else disambiguation = squareName(move.from);
      }
      san = `${t.toUpperCase()}${disambiguation}${move.captured ? "x" : ""}${dest}`;
    }
  }
  const next = makeMove(pos, move);
  if (inCheck(next)) san += legalMoves(next).length === 0 ? "#" : "+";
  return san;
}
