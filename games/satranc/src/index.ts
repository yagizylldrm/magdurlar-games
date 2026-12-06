/**
 * Satranç (satranc): FIDE movement, check, checkmate and stalemate with an in-house move generator,
 * plus platform-specific automatic draws (threefold repetition, fifty moves, insufficient material),
 * draw by agreement and resignation. See docs/games/satranc.md for the variant decisions.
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
  type SatrancHistoryEntry,
  type SatrancPlayerView,
  type SatrancPublicView,
  type SatrancResult,
  type SatrancSpectatorView,
  seatOfColor,
  squareIndex,
  squareName,
} from "@magdurlar/shared/games/satranc";
import { z } from "zod";
import {
  type Color,
  inCheck,
  insufficientMaterial,
  legalMoves,
  type Move,
  makeMove,
  type Piece,
  type Position,
  parseFen,
  positionKey,
  START_FEN,
  toFen,
  toSan,
} from "./chess.ts";

export * from "./chess.ts";

/** Marker used by infrastructure/scripts/check-engine-leak.ts. Do not remove. */
export const SATRANC_MARKER = "__MAGDURLAR_GAME_SATRANC__";

export const SatrancConfigSchema = z.strictObject({}).default({});
export type SatrancConfig = z.output<typeof SatrancConfigSchema>;

const SquareSchema = z.string().regex(/^[a-h][1-8]$/);

export const SatrancActionSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("move"),
    from: SquareSchema,
    to: SquareSchema,
    promotion: z.enum(["q", "r", "b", "n"]).optional(),
  }),
  z.strictObject({ type: z.literal("resign") }),
  z.strictObject({ type: z.literal("offerDraw") }),
  z.strictObject({ type: z.literal("respondDraw"), accept: z.boolean() }),
]);
export type SatrancActionParsed = z.output<typeof SatrancActionSchema>;

export interface SatrancState {
  /** Seat playing White (chosen by the rng at setup). */
  white: number;
  board: (Piece | null)[];
  turn: Color;
  castling: string;
  /** Raw en passant target square index after a double push, or null. */
  ep: number | null;
  halfmove: number;
  fullmove: number;
  /**
   * Repetition keys of every position since the last irreversible move (pawn move or capture), including
   * the current one. Positions before an irreversible move can never recur.
   */
  positions: string[];
  history: SatrancHistoryEntry[];
  drawOffer: number | null;
  result: SatrancResult | null;
}

export function positionOf(state: SatrancState): Position {
  return {
    board: state.board,
    turn: state.turn,
    castling: state.castling,
    ep: state.ep,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
  };
}

/** Builds a live game state from a FEN (tests and setup). */
export function stateFromFen(fen: string, white = 0): SatrancState {
  const pos = parseFen(fen);
  return {
    white,
    board: pos.board,
    turn: pos.turn,
    castling: pos.castling,
    ep: pos.ep,
    halfmove: pos.halfmove,
    fullmove: pos.fullmove,
    positions: [positionKey(pos)],
    history: [],
    drawOffer: null,
    result: null,
  };
}

/** Every action `seat` may legally send in `state` (tests, playouts). */
export function legalActions(state: SatrancState, seat: number): SatrancActionParsed[] {
  if (state.result) return [];
  const actions: SatrancActionParsed[] = [{ type: "resign" }];
  if (state.drawOffer === null) actions.push({ type: "offerDraw" });
  else if (state.drawOffer !== seat) {
    actions.push({ type: "respondDraw", accept: true }, { type: "respondDraw", accept: false });
  }
  if (seatOfColor(state.white, state.turn) === seat) {
    for (const m of legalMoves(positionOf(state))) actions.push(moveAction(m));
  }
  return actions;
}

function moveAction(m: Move): SatrancActionParsed {
  return {
    type: "move",
    from: squareName(m.from),
    to: squareName(m.to),
    ...(m.promotion ? { promotion: m.promotion } : {}),
  };
}

function findMove(moves: readonly Move[], from: number, to: number, promotion: string | undefined): Move | undefined {
  return moves.find((m) => m.from === from && m.to === to && m.promotion === promotion);
}

function publicView(state: SatrancState): SatrancPublicView {
  const pos = positionOf(state);
  const live = state.result === null;
  const last = state.history.at(-1);
  return {
    white: state.white,
    fen: toFen(pos),
    board: [...state.board],
    turn: state.turn,
    legalMoves: live
      ? legalMoves(pos).map((m) => ({
          from: squareName(m.from),
          to: squareName(m.to),
          ...(m.promotion ? { promotion: m.promotion } : {}),
        }))
      : [],
    check: inCheck(pos),
    history: state.history.map((h) => ({ ...h })),
    lastMove: last ? { from: last.from, to: last.to } : null,
    drawOffer: state.drawOffer,
    result: state.result ? { ...state.result } : null,
  };
}

export const satrancGame = defineGame<
  SatrancConfig,
  SatrancState,
  SatrancActionParsed,
  SatrancPlayerView,
  SatrancSpectatorView
>({
  id: "satranc",
  minPlayers: 2,
  maxPlayers: 2,
  configSchema: SatrancConfigSchema,
  actionSchema: SatrancActionSchema,

  setup({ rng }) {
    return stateFromFen(START_FEN, rng.int(2));
  },

  activeSeats(state) {
    return state.result ? [] : [0, 1];
  },

  validate(state, seat, action): RuleCheck {
    if (state.result) return reject("INVALID_STATE", "Oyun bitti.");
    switch (action.type) {
      case "resign":
        return ALLOWED;
      case "offerDraw":
        return state.drawOffer === null
          ? ALLOWED
          : reject("ILLEGAL_ACTION", "Bekleyen bir beraberlik teklifi zaten var.");
      case "respondDraw":
        if (state.drawOffer === null) return reject("ILLEGAL_ACTION", "Bekleyen bir beraberlik teklifi yok.");
        if (state.drawOffer === seat) return reject("ILLEGAL_ACTION", "Kendi teklifinizi yanıtlayamazsınız.");
        return ALLOWED;
      case "move": {
        if (seatOfColor(state.white, state.turn) !== seat) return reject("NOT_YOUR_TURN", "Sıra sizde değil.");
        const from = squareIndex(action.from);
        const to = squareIndex(action.to);
        const moves = legalMoves(positionOf(state)).filter((m) => m.from === from && m.to === to);
        if (moves.length === 0) return reject("ILLEGAL_ACTION", "Bu hamle kurallara uygun değil.");
        const needsPromotion = moves.some((m) => m.promotion);
        if (needsPromotion && !action.promotion) return reject("ILLEGAL_ACTION", "Terfi için bir taş seçin.");
        if (!needsPromotion && action.promotion) return reject("ILLEGAL_ACTION", "Bu hamlede terfi yapılamaz.");
        return ALLOWED;
      }
    }
  },

  apply(state, seat, action) {
    const events: EngineEvent[] = [];
    const other = 1 - seat;
    if (action.type === "resign") {
      state.result = { winner: other, reason: "resign" };
      state.drawOffer = null;
      events.push({ type: "resigned", payload: { seat } });
      return { state, events };
    }
    if (action.type === "offerDraw") {
      state.drawOffer = seat;
      events.push({ type: "draw_offered", payload: { seat } });
      return { state, events };
    }
    if (action.type === "respondDraw") {
      state.drawOffer = null;
      if (action.accept) state.result = { winner: null, reason: "agreement" };
      events.push({ type: action.accept ? "draw_accepted" : "draw_declined", payload: { seat } });
      return { state, events };
    }

    const pos = positionOf(state);
    const moves = legalMoves(pos);
    const move = findMove(moves, squareIndex(action.from), squareIndex(action.to), action.promotion);
    if (!move) throw new Error("illegal move");
    const san = toSan(pos, move, moves);
    const next = makeMove(pos, move);
    const nextMoves = legalMoves(next);
    const key = positionKey(next, nextMoves);

    state.board = next.board;
    state.turn = next.turn;
    state.castling = next.castling;
    state.ep = next.ep;
    state.halfmove = next.halfmove;
    state.fullmove = next.fullmove;
    state.positions = next.halfmove === 0 ? [key] : [...state.positions, key];
    state.history.push({ san, from: action.from, to: action.to });
    // An offer is cleared when the offerer's opponent moves; the offerer's own move keeps it pending.
    if (state.drawOffer !== null && state.drawOffer !== seat) state.drawOffer = null;
    events.push({ type: "moved", payload: { seat, san, from: action.from, to: action.to } });

    // Precedence: checkmate and stalemate first, then the automatic draws.
    if (nextMoves.length === 0) {
      state.result = inCheck(next) ? { winner: seat, reason: "checkmate" } : { winner: null, reason: "stalemate" };
    } else if (insufficientMaterial(next.board)) state.result = { winner: null, reason: "material" };
    else if (state.positions.filter((k) => k === key).length >= 3) {
      state.result = { winner: null, reason: "repetition" };
    } else if (next.halfmove >= 100) state.result = { winner: null, reason: "fifty" };
    if (state.result) {
      state.drawOffer = null;
      events.push({ type: "game_over", payload: { ...state.result } });
    }
    return { state, events };
  },

  outcome(state): GameOutcome | null {
    if (!state.result) return null;
    const { winner, reason } = state.result;
    if (winner === null) return { winnerSeats: [], scores: { 0: 0.5, 1: 0.5 }, reason };
    return { winnerSeats: [winner], scores: { [winner]: 1, [1 - winner]: 0 }, reason };
  },

  projectForPlayer(state, seat) {
    return { ...publicView(state), seat };
  },

  projectForSpectator(state) {
    return publicView(state);
  },
});

/** Production definitions of this package, picked up by apps/api/src/games/production-games.ts. */
export const registration: readonly AnyGameDefinition[] = [satrancGame as unknown as AnyGameDefinition];
