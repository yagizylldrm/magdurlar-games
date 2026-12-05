/**
 * Türk Daması (dama). Server-only game rules (Phase 2 track D). Pure: no I/O, no clocks, no global randomness.
 * Rules and variant decisions: docs/games/dama.md.
 *
 * Board: 64 squares, `index = rank * 8 + file`; White starts on ranks 2–3 and moves "up" (rank + 1).
 */
import {
  ALLOWED,
  type AnyGameDefinition,
  defineGame,
  type EngineEvent,
  type GameOutcome,
  type RuleCheck,
  reject,
} from "@magdurlar/game-engine";
import {
  DAMA_QUIET_PLY_LIMIT,
  DAMA_SIZE,
  DAMA_SQUARES,
  type DamaColor,
  type DamaLastMove,
  type DamaLegalMove,
  type DamaPiece,
  type DamaPlayerView,
  type DamaResult,
  type DamaSpectatorView,
  type DamaSquare,
  damaFile,
  damaRank,
  damaSquare,
} from "@magdurlar/shared/games/dama";
import { z } from "zod";

/** Marker used by infrastructure/scripts/check-engine-leak.ts. Do not remove. */
export const DAMA_MARKER = "__MAGDURLAR_GAME_DAMA__";

/** No options: `{}` is the only valid config. */
export const DamaConfigSchema = z.strictObject({}).default({});
export type DamaConfig = z.output<typeof DamaConfigSchema>;

const SquareSchema = z
  .number()
  .int()
  .min(0)
  .max(DAMA_SQUARES - 1);

/** A path is the start square plus every landing square; 17 covers a capture of all 16 enemy pieces. */
export const DamaActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("move"), path: z.array(SquareSchema).min(2).max(17) }),
  z.strictObject({ type: z.literal("resign") }),
  z.strictObject({ type: z.literal("offerDraw") }),
  z.strictObject({ type: z.literal("respondDraw"), accept: z.boolean() }),
]);
export type DamaAction = z.output<typeof DamaActionSchema>;

export interface DamaState {
  /** Seat playing White. */
  white: number;
  board: (DamaPiece | null)[];
  /** Seat to move. */
  turn: number;
  /** Plies played. */
  ply: number;
  /** Consecutive plies without a capture or a forward man move. */
  quietPlies: number;
  lastMove: DamaLastMove | null;
  drawOffer: number | null;
  result: DamaResult | null;
}

/** A fully resolved legal move. */
export interface DamaMove {
  path: DamaSquare[];
  /** Captured squares in capture order. */
  captured: DamaSquare[];
}

type Dir = readonly [dRank: number, dFile: number];
const KING_DIRS: readonly Dir[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function forwardOf(color: DamaColor): number {
  return color === "white" ? 1 : -1;
}

/** Men move and capture forward or sideways; never backwards or diagonally. */
function manDirs(color: DamaColor): readonly Dir[] {
  return [
    [forwardOf(color), 0],
    [0, -1],
    [0, 1],
  ];
}

export function colorOf(state: Pick<DamaState, "white">, seat: number): DamaColor {
  return seat === state.white ? "white" : "black";
}

export function seatOf(state: Pick<DamaState, "white">, color: DamaColor): number {
  return color === "white" ? state.white : 1 - state.white;
}

function promotionRank(color: DamaColor): number {
  return color === "white" ? DAMA_SIZE - 1 : 0;
}

function step(square: DamaSquare, [dr, df]: Dir, distance = 1): DamaSquare | null {
  const r = damaRank(square) + dr * distance;
  const f = damaFile(square) + df * distance;
  if (r < 0 || r >= DAMA_SIZE || f < 0 || f >= DAMA_SIZE) return null;
  return damaSquare(f, r);
}

function isReverse(a: Dir | null, b: Dir): boolean {
  return a !== null && a[0] === -b[0] && a[1] === -b[1];
}

/**
 * Every maximal capture sequence of the piece on `from`. Captured pieces are removed as they are jumped
 * (Turkish rule), the moving piece leaves its start square, and a capturing piece never reverses 180°.
 * A man that reaches the last rank mid-sequence keeps capturing as a man (promotion happens at the end).
 */
function captureSequences(board: readonly (DamaPiece | null)[], from: DamaSquare): DamaMove[] {
  const piece = board[from];
  if (!piece) return [];
  const work = board.slice();
  work[from] = null;
  const dirs = piece.king ? KING_DIRS : manDirs(piece.color);
  const out: DamaMove[] = [];

  const dfs = (at: DamaSquare, path: DamaSquare[], captured: DamaSquare[], last: Dir | null) => {
    let extended = false;
    for (const dir of dirs) {
      if (isReverse(last, dir)) continue;
      // Find the first occupied square in this direction (men: only the adjacent one).
      let distance = 1;
      let over = step(at, dir, distance);
      if (piece.king) {
        while (over !== null && work[over] === null) {
          distance += 1;
          over = step(at, dir, distance);
        }
      }
      if (over === null) continue;
      const target = work[over];
      if (!target || target.color === piece.color) continue;
      // Landing squares: men exactly one beyond; kings any empty square beyond, until blocked.
      let landing = step(over, dir);
      while (landing !== null && work[landing] === null) {
        extended = true;
        work[over] = null;
        dfs(landing, [...path, landing], [...captured, over], dir);
        work[over] = target;
        if (!piece.king) break;
        landing = step(landing, dir);
      }
    }
    if (!extended && captured.length > 0) out.push({ path, captured });
  };

  dfs(from, [from], [], null);
  return out;
}

function quietMoves(board: readonly (DamaPiece | null)[], from: DamaSquare): DamaMove[] {
  const piece = board[from];
  if (!piece) return [];
  const out: DamaMove[] = [];
  for (const dir of piece.king ? KING_DIRS : manDirs(piece.color)) {
    for (let distance = 1; ; distance++) {
      const to = step(from, dir, distance);
      if (to === null || board[to] !== null) break;
      out.push({ path: [from, to], captured: [] });
      if (!piece.king) break;
    }
  }
  return out;
}

/** All legal moves for `color`: captures are mandatory and only maximum-capture sequences are legal. */
export function generateMoves(board: readonly (DamaPiece | null)[], color: DamaColor): DamaMove[] {
  const captures: DamaMove[] = [];
  let best = 0;
  for (let sq = 0; sq < DAMA_SQUARES; sq++) {
    if (board[sq]?.color !== color) continue;
    for (const move of captureSequences(board, sq)) {
      if (move.captured.length > best) {
        best = move.captured.length;
        captures.length = 0;
      }
      if (move.captured.length === best) captures.push(move);
    }
  }
  if (best > 0) return dedupe(captures);
  const quiet: DamaMove[] = [];
  for (let sq = 0; sq < DAMA_SQUARES; sq++) {
    if (board[sq]?.color === color) quiet.push(...quietMoves(board, sq));
  }
  return quiet;
}

/** Different branches can land on the same squares (a path determines its captures); keep one of each. */
function dedupe(moves: DamaMove[]): DamaMove[] {
  const seen = new Set<string>();
  return moves.filter((m) => {
    const key = m.path.join(",");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function samePath(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function initialBoard(): (DamaPiece | null)[] {
  const board: (DamaPiece | null)[] = Array.from({ length: DAMA_SQUARES }, () => null);
  for (let file = 0; file < DAMA_SIZE; file++) {
    for (const rank of [1, 2]) board[damaSquare(file, rank)] = { color: "white", king: false };
    for (const rank of [5, 6]) board[damaSquare(file, rank)] = { color: "black", king: false };
  }
  return board;
}

function piecesOf(board: readonly (DamaPiece | null)[], color: DamaColor): DamaPiece[] {
  return board.filter((p): p is DamaPiece => p?.color === color);
}

/** Decides the result after `mover` completed a move, or null when play continues. */
function judge(state: DamaState, mover: number): DamaResult | null {
  const opponent = 1 - mover;
  const opponentColor = colorOf(state, opponent);
  if (piecesOf(state.board, opponentColor).length === 0) return { winner: mover, reason: "noPieces" };
  if (generateMoves(state.board, opponentColor).length === 0) return { winner: mover, reason: "noMoves" };
  const white = piecesOf(state.board, "white");
  const black = piecesOf(state.board, "black");
  if (white.length === 1 && black.length === 1 && white[0]?.king && black[0]?.king) {
    return { winner: null, reason: "kingVsKing" };
  }
  if (state.quietPlies >= DAMA_QUIET_PLY_LIMIT) return { winner: null, reason: "quietMoves" };
  return null;
}

function publicView(state: DamaState): DamaSpectatorView {
  const legalMoves: DamaLegalMove[] = state.result
    ? []
    : generateMoves(state.board, colorOf(state, state.turn)).map((m) => ({
        path: [...m.path],
        captures: m.captured.length,
      }));
  return {
    white: state.white,
    board: state.board.map((p) => (p ? { color: p.color, king: p.king } : null)),
    turn: state.turn,
    legalMoves,
    lastMove: state.lastMove ? { path: [...state.lastMove.path], captured: [...state.lastMove.captured] } : null,
    drawOffer: state.drawOffer,
    quietPlies: state.quietPlies,
    result: state.result ? { ...state.result } : null,
  };
}

function validateMove(state: DamaState, seat: number, path: readonly number[]): RuleCheck {
  if (seat !== state.turn) return reject("NOT_YOUR_TURN", "Sıra sizde değil.");
  const color = colorOf(state, seat);
  const moves = generateMoves(state.board, color);
  if (moves.some((m) => samePath(m.path, path))) return ALLOWED;
  const start = path[0] as number;
  if (state.board[start]?.color !== color) return reject("ILLEGAL_ACTION", "Kendi taşınızı seçin.");
  const best = moves[0]?.captured.length ?? 0;
  if (best > 0) {
    // A piece that can capture but chose a shorter (or wrong) sequence vs. a piece that cannot capture at all.
    const pieceCaptures = captureSequences(state.board, start).length > 0;
    return reject(
      "ILLEGAL_ACTION",
      pieceCaptures
        ? `En çok taş alan hamleyi oynamalısınız (${best} taş).`
        : "Taş almak zorunlu; alabileceğiniz taşı alın.",
    );
  }
  return reject("ILLEGAL_ACTION", "Bu hamle kurallara uygun değil.");
}

export const damaGame = defineGame<DamaConfig, DamaState, DamaAction, DamaPlayerView, DamaSpectatorView>({
  id: "dama",
  minPlayers: 2,
  maxPlayers: 2,
  configSchema: DamaConfigSchema,
  actionSchema: DamaActionSchema,

  setup({ rng }) {
    const white = rng.int(2);
    return {
      white,
      board: initialBoard(),
      turn: white,
      ply: 0,
      quietPlies: 0,
      lastMove: null,
      drawOffer: null,
      result: null,
    };
  },

  /** Both seats while live: resign and draw offers/answers may come off-turn; `validate` orders moves. */
  activeSeats(state) {
    return state.result ? [] : [0, 1];
  },

  validate(state, seat, action): RuleCheck {
    if (state.result) return reject("INVALID_STATE", "Oyun bitti.");
    if (seat !== 0 && seat !== 1) return reject("INVALID_STATE", "Bu oyunda koltuğunuz yok.");
    switch (action.type) {
      case "move":
        return validateMove(state, seat, action.path);
      case "resign":
        return ALLOWED;
      case "offerDraw":
        if (state.drawOffer !== null) return reject("ILLEGAL_ACTION", "Bekleyen bir beraberlik teklifi zaten var.");
        return ALLOWED;
      case "respondDraw":
        if (state.drawOffer === null) return reject("ILLEGAL_ACTION", "Yanıtlanacak bir beraberlik teklifi yok.");
        if (state.drawOffer === seat) return reject("ILLEGAL_ACTION", "Kendi teklifinizi yanıtlayamazsınız.");
        return ALLOWED;
    }
  },

  apply(state, seat, action) {
    const events: EngineEvent[] = [];
    switch (action.type) {
      case "resign":
        state.result = { winner: 1 - seat, reason: "resign" };
        state.drawOffer = null;
        events.push({ type: "resigned", payload: { seat } });
        break;
      case "offerDraw":
        state.drawOffer = seat;
        events.push({ type: "draw_offered", payload: { seat } });
        break;
      case "respondDraw":
        state.drawOffer = null;
        if (action.accept) state.result = { winner: null, reason: "agreement" };
        events.push({ type: "draw_answered", payload: { seat, accept: action.accept } });
        break;
      case "move": {
        const color = colorOf(state, seat);
        const move = generateMoves(state.board, color).find((m) => samePath(m.path, action.path));
        if (!move) throw new Error("illegal move");
        const from = move.path[0] as DamaSquare;
        const to = move.path[move.path.length - 1] as DamaSquare;
        const piece = state.board[from] as DamaPiece;
        const advanced = !piece.king && damaRank(to) !== damaRank(from);
        state.board[from] = null;
        for (const sq of move.captured) state.board[sq] = null;
        // Promotion happens only when the whole move ends on the last rank.
        const promoted = !piece.king && damaRank(to) === promotionRank(color);
        state.board[to] = { color, king: piece.king || promoted };
        state.quietPlies = move.captured.length > 0 || advanced ? 0 : state.quietPlies + 1;
        state.lastMove = { path: [...move.path], captured: [...move.captured] };
        // A pending offer is declined when the offerer's opponent moves.
        if (state.drawOffer !== null && state.drawOffer !== seat) state.drawOffer = null;
        state.ply += 1;
        state.turn = 1 - seat;
        events.push({ type: "moved", payload: { seat, path: move.path, captured: move.captured, promoted } });
        state.result = judge(state, seat);
        if (state.result) state.drawOffer = null;
        break;
      }
    }
    if (state.result) events.push({ type: "game_completed", payload: { ...state.result } });
    return { state, events };
  },

  outcome(state): GameOutcome | null {
    if (!state.result) return null;
    const { winner, reason } = state.result;
    if (winner === null) return { winnerSeats: [], scores: { 0: 0.5, 1: 0.5 }, reason };
    return { winnerSeats: [winner], scores: { [winner]: 1, [1 - winner]: 0 }, reason };
  },

  projectForPlayer(state, seat): DamaPlayerView {
    return { ...publicView(state), seat };
  },

  projectForSpectator(state): DamaSpectatorView {
    return publicView(state);
  },
});

/** Production definitions of this package, picked up by apps/api/src/games/production-games.ts. */
export const registration: readonly AnyGameDefinition[] = [damaGame as unknown as AnyGameDefinition];
