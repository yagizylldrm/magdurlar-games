/**
 * Normal Okey (`okey`): 4 seats, draw-or-take then discard, finish with 14 tiles in melds or 7 pairs.
 * Every seat starts with `startingPoints`; a finish costs every other seat 2 (×2 okey discard, ×2 pairs).
 * The game ends when a seat reaches 0 or below; the highest points win.
 */
import {
  ALLOWED,
  defineGame,
  type EngineEvent,
  type GameOutcome,
  leaders,
  nextSeat,
  type Rng,
  type RuleCheck,
  reject,
  toRecord,
} from "@magdurlar/game-engine";
import {
  analyzeMeld,
  analyzePair,
  isWild,
  type OkeyAction,
  type OkeyLastHand,
  type OkeyPhase,
  type OkeyPlayerView,
  type OkeyPublicView,
  type OkeySpectatorView,
  previousSeat,
  TILE_COUNT,
  type TileFace,
} from "@magdurlar/shared/games/okey";
import { z } from "zod";
import { cloneJson, dealTiles, SEAT_COUNT, without } from "./common.ts";

export const OkeyConfigSchema = z
  .strictObject({
    startingPoints: z.union([z.literal(10), z.literal(20), z.literal(30)]).default(20),
  })
  .default({ startingPoints: 20 });
export type OkeyConfig = z.output<typeof OkeyConfigSchema>;

const tileId = z
  .number()
  .int()
  .min(0)
  .max(TILE_COUNT - 1);

export const OkeyActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("draw"), from: z.enum(["stock", "discard"]) }),
  z.strictObject({ type: z.literal("discard"), tile: tileId }),
  z.strictObject({
    type: z.literal("finish"),
    discard: tileId,
    groups: z.array(z.array(tileId).min(1).max(14)).min(1).max(14),
  }),
]) satisfies z.ZodType<OkeyAction>;

export const FINISH_LOSS = 2;

export interface OkeyState {
  variant: "okey";
  config: OkeyConfig;
  seatCount: number;
  phase: OkeyPhase;
  dealer: number;
  turn: number;
  handNumber: number;
  indicator: number;
  okey: TileFace;
  /** Closed stock: hidden from everyone. */
  stock: number[];
  /** Hidden: each rack is visible only to its owner. */
  racks: number[][];
  discards: number[][];
  points: number[];
  lastHand: OkeyLastHand | null;
}

function startHand(state: OkeyState, rng: Rng): void {
  const deal = dealTiles(rng, state.dealer, state.seatCount, 14);
  state.indicator = deal.indicator;
  state.okey = deal.okey;
  state.racks = deal.racks;
  state.stock = deal.stock;
  state.discards = Array.from({ length: state.seatCount }, () => []);
  state.turn = nextSeat(state.dealer, state.seatCount);
  state.phase = "discard";
  state.handNumber += 1;
}

/** Classifies a finishing grouping of the 14 tiles left after the discard, or returns a player-facing error. */
export function classifyFinish(
  remaining: readonly number[],
  groups: readonly (readonly number[])[],
  okey: TileFace,
): { how: "melds" | "pairs" } | { error: string } {
  const flat = groups.flat();
  if (
    flat.length !== remaining.length ||
    new Set(flat).size !== flat.length ||
    !flat.every((t) => remaining.includes(t))
  ) {
    return { error: "Gruplar ıstakanızdaki taşlarla eşleşmiyor." };
  }
  if (groups.length === 7 && groups.every((g) => g.length === 2)) {
    if (groups.every((g) => analyzePair(g, okey))) return { how: "pairs" };
    return { error: "Çiftler aynı taşlardan oluşmalı." };
  }
  if (groups.every((g) => analyzeMeld(g, okey))) return { how: "melds" };
  return { error: "Geçersiz per: seriler aynı renkte ardışık, perler farklı renkte aynı sayıda olmalı." };
}

export const okeyGame = defineGame<OkeyConfig, OkeyState, OkeyAction, OkeyPlayerView, OkeySpectatorView>({
  id: "okey",
  minPlayers: 4,
  maxPlayers: 4,
  configSchema: OkeyConfigSchema,
  actionSchema: OkeyActionSchema,

  checkSeats(_config, seatCount) {
    return seatCount === SEAT_COUNT ? null : "Okey 4 oyuncuyla oynanır.";
  },

  setup({ seats, config, rng }) {
    const state: OkeyState = {
      variant: "okey",
      config,
      seatCount: seats.length,
      phase: "discard",
      dealer: rng.int(seats.length),
      turn: 0,
      handNumber: 0,
      indicator: 0,
      okey: { color: 0, n: 1 },
      stock: [],
      racks: [],
      discards: [],
      points: seats.map(() => config.startingPoints),
      lastHand: null,
    };
    startHand(state, rng);
    return state;
  },

  activeSeats(state) {
    return state.phase === "complete" ? [] : [state.turn];
  },

  validate(state, seat, action): RuleCheck {
    if (state.phase === "complete") return reject("INVALID_STATE", "Oyun bitti.");
    if (seat !== state.turn) return reject("NOT_YOUR_TURN", "Sıra sizde değil.");
    const rack = state.racks[seat] ?? [];
    if (action.type === "draw") {
      if (state.phase !== "draw") return reject("ILLEGAL_ACTION", "Bu tur taşınızı zaten aldınız; bir taş atın.");
      if (action.from === "stock" && state.stock.length === 0) return reject("ILLEGAL_ACTION", "Destede taş kalmadı.");
      if (action.from === "discard" && (state.discards[previousSeat(seat, state.seatCount)] ?? []).length === 0) {
        return reject("ILLEGAL_ACTION", "Alınacak atılmış taş yok.");
      }
      return ALLOWED;
    }
    if (state.phase !== "discard") return reject("ILLEGAL_ACTION", "Önce desteden ya da yandan taş almalısınız.");
    const tile = action.type === "discard" ? action.tile : action.discard;
    if (!rack.includes(tile)) return reject("ILLEGAL_ACTION", "Bu taş ıstakanızda değil.");
    if (action.type === "discard") return ALLOWED;
    const remaining = without(rack, [tile]) ?? [];
    const result = classifyFinish(remaining, action.groups, state.okey);
    if ("error" in result) return reject("ILLEGAL_ACTION", result.error);
    return ALLOWED;
  },

  apply(state, seat, action, { rng }) {
    const events: EngineEvent[] = [];
    const rack = state.racks[seat] as number[];
    if (action.type === "draw") {
      const tile =
        action.from === "stock"
          ? (state.stock.pop() as number)
          : (state.discards[previousSeat(seat, state.seatCount)]?.pop() as number);
      rack.push(tile);
      state.phase = "discard";
      events.push({ type: "drew", payload: { seat, from: action.from, tile } });
      return { state, events };
    }
    const tile = action.type === "discard" ? action.tile : action.discard;
    rack.splice(rack.indexOf(tile), 1);
    (state.discards[seat] as number[]).push(tile);
    if (action.type === "discard") {
      events.push({ type: "discarded", payload: { seat, tile } });
      if (state.stock.length > 0) {
        state.turn = nextSeat(seat, state.seatCount);
        state.phase = "draw";
        return { state, events };
      }
      // Stock exhausted without a finish: the hand is void and re-dealt with no score change.
      state.lastHand = {
        winner: null,
        how: "void",
        deltas: state.points.map(() => 0),
        okeyDiscard: false,
      };
      events.push({ type: "hand_void", payload: { hand: state.handNumber } });
    } else {
      const result = classifyFinish(rack, action.groups, state.okey);
      if ("error" in result) throw new Error("finish was not validated");
      const okeyDiscard = isWild(tile, state.okey);
      const multiplier = (okeyDiscard ? 2 : 1) * (result.how === "pairs" ? 2 : 1);
      const deltas = state.points.map((_, s) => (s === seat ? 0 : -FINISH_LOSS * multiplier));
      state.points = state.points.map((p, s) => p + (deltas[s] ?? 0));
      state.lastHand = { winner: seat, how: result.how, deltas, okeyDiscard };
      events.push({
        type: "finished",
        payload: { seat, discard: tile, groups: action.groups, how: result.how, deltas },
      });
      if (state.points.some((p) => p <= 0)) {
        state.phase = "complete";
        events.push({ type: "game_completed", payload: { points: state.points } });
        return { state, events };
      }
    }
    state.dealer = nextSeat(state.dealer, state.seatCount);
    startHand(state, rng);
    events.push({ type: "hand_dealt", payload: { hand: state.handNumber, dealer: state.dealer } });
    return { state, events };
  },

  outcome(state): GameOutcome | null {
    if (state.phase !== "complete") return null;
    const scores = toRecord(state.points);
    return { winnerSeats: leaders(scores), scores };
  },

  projectForPlayer(state, seat) {
    const prev = previousSeat(seat, state.seatCount);
    return {
      ...publicView(state),
      seat,
      rack: [...(state.racks[seat] ?? [])],
      canTakeDiscard: state.phase === "draw" && state.turn === seat && (state.discards[prev] ?? []).length > 0,
    };
  },

  projectForSpectator(state) {
    return publicView(state);
  },
});

function publicView(state: OkeyState): OkeyPublicView {
  return {
    variant: "okey",
    dealer: state.dealer,
    turn: state.phase === "complete" ? null : state.turn,
    phase: state.phase,
    indicator: state.indicator,
    okey: { ...state.okey },
    stockCount: state.stock.length,
    discards: cloneJson(state.discards),
    rackCounts: state.racks.map((r) => r.length),
    lastHand: state.lastHand ? cloneJson(state.lastHand) : null,
    handNumber: state.handNumber,
    points: [...state.points],
    startingPoints: state.config.startingPoints,
  };
}
