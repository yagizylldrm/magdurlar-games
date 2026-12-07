/**
 * Tavla (tavla): Turkish backgammon. Server-only game rules.
 *
 * Classic backgammon movement, Mars scoring (2 points when the loser bore off nothing), no doubling cube and
 * no triple game. A match is played to `matchPoints`. Each game opens with a single-die roll by each player
 * (ties re-roll); the higher roller then rolls both dice for the first turn. Checker moves are provisional
 * until the player confirms the turn, and can be taken back until then. See docs/games/tavla.md.
 */
import {
  ALLOWED,
  type AnyGameDefinition,
  defineGame,
  type EngineEvent,
  type GameOutcome,
  type Rng,
  type RuleCheck,
  reject,
  toRecord,
} from "@magdurlar/game-engine";
import {
  TAVLA_CHECKERS,
  TAVLA_COLORS,
  TAVLA_DEFAULT_MATCH_POINTS,
  type TavlaAction,
  type TavlaLastGame,
  type TavlaLastRoll,
  type TavlaPhase,
  type TavlaPlayedStep,
  type TavlaPlayerView,
  type TavlaPoint,
  type TavlaSpectatorView,
  type TavlaView,
} from "@magdurlar/shared/games/tavla";
import { z } from "zod";
import {
  applyStep,
  legalSteps,
  maxDiceUsable,
  type Position,
  replay,
  samePosition,
  sameStep,
  stepFor,
  type TurnPosition,
} from "./rules.ts";

export * from "./rules.ts";

/** Marker used by infrastructure/scripts/check-engine-leak.ts. Do not remove. */
export const TAVLA_MARKER = "__MAGDURLAR_GAME_TAVLA__";

export const TavlaConfigSchema = z
  .strictObject({
    matchPoints: z.union([z.literal(1), z.literal(3), z.literal(5), z.literal(7)]).default(TAVLA_DEFAULT_MATCH_POINTS),
  })
  .default({ matchPoints: TAVLA_DEFAULT_MATCH_POINTS });
export type TavlaConfig = z.output<typeof TavlaConfigSchema>;

const PointSchema = z.number().int().min(1).max(24);
const DieSchema = z.number().int().min(1).max(6);

export const TavlaActionSchema: z.ZodType<TavlaAction> = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("roll") }),
  z.strictObject({
    type: z.literal("move"),
    from: z.union([PointSchema, z.literal("bar")]),
    to: z.union([PointSchema, z.literal("off")]),
    die: DieSchema,
  }),
  z.strictObject({ type: z.literal("resign") }),
  z.strictObject({ type: z.literal("undo") }),
  z.strictObject({ type: z.literal("reset") }),
  z.strictObject({ type: z.literal("confirm") }),
]);
export type { TavlaAction };

/**
 * The unconfirmed turn. `start` is the committed position and dice at the beginning of the turn; the state's
 * own board and dice always equal `start` with `moves` replayed.
 */
export interface TavlaDraft {
  seat: number;
  start: TurnPosition;
  moves: TavlaPlayedStep[];
}

export interface TavlaState extends Position {
  config: TavlaConfig;
  phase: TavlaPhase;
  /** Seat to roll or move (meaningful in "roll" and "move"). */
  turn: number;
  /** Dice still to be played this turn. */
  dice: number[];
  lastRoll: TavlaLastRoll | null;
  openingRolls: [number | null, number | null];
  score: [number, number];
  gameNumber: number;
  lastGame: TavlaLastGame | null;
  resignedBy: number | null;
  /** Absent in states saved before transactional turns. */
  draft?: TavlaDraft | null;
}

/** Standard starting position: white 2×24, 5×13, 3×8, 5×6; black mirrored. */
export function initialPoints(): TavlaPoint[] {
  const points: TavlaPoint[] = Array.from({ length: 24 }, () => ({ owner: null, count: 0 }));
  const place = (point: number, owner: number, count: number) => {
    points[point - 1] = { owner, count };
  };
  place(24, 0, 2);
  place(13, 0, 5);
  place(8, 0, 3);
  place(6, 0, 5);
  place(1, 1, 2);
  place(12, 1, 5);
  place(17, 1, 3);
  place(19, 1, 5);
  return points;
}

function resetBoard(state: TavlaState): void {
  state.points = initialPoints();
  state.bar = [0, 0];
  state.off = [0, 0];
  state.phase = "opening";
  state.dice = [];
  state.lastRoll = null;
  state.openingRolls = [null, null];
  state.draft = null;
}

function rollDie(rng: Rng): number {
  return rng.int(6) + 1;
}

function endTurn(state: TavlaState): void {
  state.dice = [];
  state.turn = 1 - state.turn;
  state.phase = "roll";
  state.draft = null;
}

function snapshot(state: TavlaState): TurnPosition {
  return replay({ points: state.points, bar: state.bar, off: state.off, dice: state.dice }, state.turn, []);
}

/**
 * The turn's draft, without mutating the state. A state with no draft (saved before transactional turns) or
 * with one that no longer matches the board starts a new draft at the current position, so nothing played
 * earlier can be taken back.
 */
function currentDraft(state: TavlaState): TavlaDraft {
  const draft = state.draft;
  if (draft && draft.seat === state.turn && samePosition(replay(draft.start, draft.seat, draft.moves), state)) {
    return draft;
  }
  return { seat: state.turn, start: snapshot(state), moves: [] };
}

function restore(state: TavlaState, position: TurnPosition): void {
  state.points = position.points;
  state.bar = position.bar;
  state.off = position.off;
  state.dice = position.dice;
}

function finishGame(state: TavlaState, winner: number, events: EngineEvent[]): void {
  const loser = 1 - winner;
  const mars = (state.off[loser] ?? 0) === 0;
  const points = mars ? 2 : 1;
  state.score[winner] = (state.score[winner] ?? 0) + points;
  state.lastGame = { winner, points, mars };
  state.dice = [];
  state.draft = null;
  events.push({ type: "game_won", payload: { winner, points, mars, gameNumber: state.gameNumber } });
  if ((state.score[winner] ?? 0) >= state.config.matchPoints) {
    state.phase = "matchOver";
    events.push({ type: "match_won", payload: { winner, score: [...state.score] } });
  } else {
    state.phase = "gameOver";
  }
}

const PROBLEM_MESSAGES = {
  "bar-first": "Önce kırık pulunuzu oyuna sokmalısınız.",
  "no-checker": "Seçtiğiniz yerde pulunuz yok.",
  blocked: "Bu hane rakip tarafından kapatılmış.",
  "not-home": "Tüm pullarınız eve gelmeden pul toplayamazsınız.",
  "not-highest": "Büyük zarla yalnızca en geride kalan pulunuzu toplayabilirsiniz.",
} as const;

function validateMove(state: TavlaState, seat: number, action: Extract<TavlaAction, { type: "move" }>): RuleCheck {
  if (!state.dice.includes(action.die)) return reject("ILLEGAL_ACTION", "Bu zar bu elde kullanılamaz.");
  const step = stepFor(state, seat, action.from, action.die);
  if (typeof step === "string") return reject("ILLEGAL_ACTION", PROBLEM_MESSAGES[step]);
  if (step.to !== action.to) return reject("ILLEGAL_ACTION", "Hedef hane zarla uyuşmuyor.");
  if (!legalSteps(state, seat, state.dice).some((s) => sameStep(s, step))) {
    return reject(
      "ILLEGAL_ACTION",
      "Zarların olabildiğince fazlasını kullanmalısınız; tek zar oynanabiliyorsa büyük zar oynanmalı.",
    );
  }
  return ALLOWED;
}

function draftView(state: TavlaState): TavlaView["draft"] {
  if (state.phase !== "move") return null;
  const playable = maxDiceUsable(state, state.turn, state.dice);
  return { moves: currentDraft(state).moves.map((m) => ({ ...m })), playable, canConfirm: playable === 0 };
}

function view(state: TavlaState, seat: number | null): TavlaView {
  const myMove = seat !== null && state.phase === "move" && state.turn === seat;
  return {
    seat,
    colors: [TAVLA_COLORS[0], TAVLA_COLORS[1]],
    points: state.points.map((p) => ({ ...p })),
    bar: [...state.bar],
    off: [...state.off],
    phase: state.phase,
    turn: state.turn,
    dice: [...state.dice],
    lastRoll: state.lastRoll ? { ...state.lastRoll, dice: [...state.lastRoll.dice] } : null,
    openingRolls: [...state.openingRolls],
    legalSteps: myMove ? legalSteps(state, seat, state.dice) : [],
    matchPoints: state.config.matchPoints,
    score: [...state.score],
    gameNumber: state.gameNumber,
    lastGame: state.lastGame ? { ...state.lastGame } : null,
    resignedBy: state.resignedBy,
    draft: draftView(state),
  };
}

export const tavlaGame = defineGame<TavlaConfig, TavlaState, TavlaAction, TavlaPlayerView, TavlaSpectatorView>({
  id: "tavla",
  minPlayers: 2,
  maxPlayers: 2,
  configSchema: TavlaConfigSchema,
  actionSchema: TavlaActionSchema,

  setup({ config }) {
    const state: TavlaState = {
      config,
      points: [],
      bar: [0, 0],
      off: [0, 0],
      phase: "opening",
      turn: 0,
      dice: [],
      lastRoll: null,
      openingRolls: [null, null],
      score: [0, 0],
      gameNumber: 1,
      lastGame: null,
      resignedBy: null,
    };
    resetBoard(state);
    return state;
  },

  // Both seats stay active while the match is live so either may resign at any time; validate enforces turns.
  activeSeats(state) {
    return state.phase === "matchOver" ? [] : [0, 1];
  },

  validate(state, seat, action): RuleCheck {
    if (state.phase === "matchOver") return reject("INVALID_STATE", "Maç bitti.");
    if (seat !== 0 && seat !== 1) return reject("NOT_YOUR_TURN", "Bu oyunda koltuğunuz yok.");
    if (action.type === "resign") return ALLOWED;
    if (action.type === "roll") {
      switch (state.phase) {
        case "gameOver":
          return ALLOWED;
        case "opening": {
          const [a, b] = state.openingRolls;
          const tie = a !== null && a === b;
          if (state.openingRolls[seat] !== null && !tie) {
            return reject("NOT_YOUR_TURN", "Rakibinizin başlangıç zarını atması bekleniyor.");
          }
          return ALLOWED;
        }
        case "roll":
          return seat === state.turn ? ALLOWED : reject("NOT_YOUR_TURN", "Sıra sizde değil.");
        default:
          return seat === state.turn
            ? reject("ILLEGAL_ACTION", "Zarlar atıldı; pullarınızı oynayın.")
            : reject("NOT_YOUR_TURN", "Sıra sizde değil.");
      }
    }
    if (state.phase !== "move") {
      if (state.phase === "roll" && seat !== state.turn) return reject("NOT_YOUR_TURN", "Sıra sizde değil.");
      return reject("ILLEGAL_ACTION", "Önce zar atmalısınız.");
    }
    if (seat !== state.turn) return reject("NOT_YOUR_TURN", "Sıra sizde değil.");
    switch (action.type) {
      case "move":
        return validateMove(state, seat, action);
      case "undo":
      case "reset":
        return currentDraft(state).moves.length > 0 ? ALLOWED : reject("ILLEGAL_ACTION", "Geri alınacak hamle yok.");
      case "confirm":
        // Every accepted step begins a maximum-length sequence, so "nothing left to play" means complete.
        return legalSteps(state, seat, state.dice).length === 0
          ? ALLOWED
          : reject("ILLEGAL_ACTION", "Önce zorunlu hamlelerin tamamını oynamalısınız.");
    }
  },

  apply(state, seat, action, { rng }) {
    const events: EngineEvent[] = [];
    if (action.type === "resign") {
      // Unconfirmed moves never count.
      if (state.phase === "move") restore(state, replay(currentDraft(state).start, seat, []));
      state.draft = null;
      state.resignedBy = seat;
      state.phase = "matchOver";
      state.dice = [];
      events.push({ type: "resigned", payload: { seat } });
      return { state, events };
    }
    if (action.type === "roll") {
      if (state.phase === "gameOver") {
        state.gameNumber += 1;
        resetBoard(state);
        events.push({ type: "game_started", payload: { gameNumber: state.gameNumber } });
      }
      if (state.phase === "opening") {
        const [a, b] = state.openingRolls;
        if (a !== null && a === b) state.openingRolls = [null, null];
        const die = rollDie(rng);
        state.openingRolls[seat] = die;
        events.push({ type: "opening_roll", payload: { seat, die } });
        const [x, y] = state.openingRolls;
        if (x !== null && y !== null) {
          if (x === y) events.push({ type: "opening_tie", payload: { die: x } });
          else {
            state.turn = x > y ? 0 : 1;
            state.phase = "roll";
            events.push({ type: "opening_decided", payload: { starter: state.turn } });
          }
        }
        return { state, events };
      }
      const first = rollDie(rng);
      const second = rollDie(rng);
      state.dice = first === second ? [first, first, first, first] : [first, second];
      state.lastRoll = { seat, dice: [first, second], blocked: false };
      state.phase = "move";
      events.push({ type: "rolled", payload: { seat, dice: [first, second] } });
      if (legalSteps(state, seat, state.dice).length === 0) {
        // Genuinely blocked: there is nothing to review, so the turn passes by itself.
        state.lastRoll.blocked = true;
        events.push({ type: "turn_passed", payload: { seat, unusedDice: [...state.dice] } });
        endTurn(state);
      } else {
        state.draft = { seat, start: snapshot(state), moves: [] };
      }
      return { state, events };
    }
    const draft = currentDraft(state);
    switch (action.type) {
      case "move": {
        const step = { from: action.from, to: action.to, die: action.die };
        const hit = applyStep(state, seat, step);
        state.dice.splice(state.dice.indexOf(action.die), 1);
        state.draft = { ...draft, moves: [...draft.moves, { ...step, hit }] };
        events.push({ type: "moved", payload: { seat, ...step, hit, provisional: true } });
        break;
      }
      case "undo": {
        const moves = draft.moves.slice(0, -1);
        restore(state, replay(draft.start, seat, moves));
        state.draft = { ...draft, moves };
        events.push({ type: "move_undone", payload: { seat, step: draft.moves.at(-1) } });
        break;
      }
      case "reset":
        restore(state, replay(draft.start, seat, []));
        state.draft = { ...draft, moves: [] };
        events.push({ type: "turn_reset", payload: { seat, undone: draft.moves.length } });
        break;
      case "confirm":
        if ((state.off[seat] ?? 0) === TAVLA_CHECKERS) finishGame(state, seat, events);
        else {
          events.push({
            type: "turn_confirmed",
            payload: { seat, moves: draft.moves, unusedDice: [...state.dice] },
          });
          endTurn(state);
        }
        break;
    }
    return { state, events };
  },

  outcome(state): GameOutcome | null {
    if (state.phase !== "matchOver") return null;
    const winner =
      state.resignedBy !== null ? 1 - state.resignedBy : (state.score[0] ?? 0) >= state.config.matchPoints ? 0 : 1;
    return {
      winnerSeats: [winner],
      scores: toRecord(state.score),
      reason: state.resignedBy !== null ? "resign" : "match",
    };
  },

  projectForPlayer(state, seat) {
    return view(state, seat);
  },

  projectForSpectator(state) {
    return view(state, null);
  },
});

/** Production definitions of this package, picked up by apps/api/src/games/production-games.ts. */
export const registration: readonly AnyGameDefinition[] = [tavlaGame as unknown as AnyGameDefinition];
