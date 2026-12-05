/**
 * 101 Okey (`okey-101`): 4 seats, individually or in opposite pairs. Players open (açma) with melds worth
 * at least 101 or with 5+ pairs, then lay new melds and add to runs and sets (işleme). The finisher scores
 * -101; everybody else scores what is left in hand. After `hands` hands the lowest total wins.
 */
import {
  ALLOWED,
  defineGame,
  type EngineEvent,
  type GameOutcome,
  nextSeat,
  oppositePartners,
  type Rng,
  type RuleCheck,
  reject,
  teamTotals,
  toRecord,
} from "@magdurlar/game-engine";
import {
  analyzeMeld,
  analyzePair,
  analyzeSet,
  effectiveFace,
  extendMeld,
  handTileValue,
  isWild,
  meldValue,
  OKEY101_PENALTY,
  type Okey101Action,
  type Okey101Penalty,
  type Okey101PlayerView,
  type Okey101PublicView,
  type Okey101SpectatorView,
  type OkeyLastHand,
  type OkeyPhase,
  OPEN_MIN_PAIRS,
  OPEN_THRESHOLD,
  previousSeat,
  type RunShape,
  type SetShape,
  TILE_COUNT,
  type TileFace,
} from "@magdurlar/shared/games/okey";
import { z } from "zod";
import { cloneJson, dealTiles, SEAT_COUNT, without } from "./common.ts";

export const Okey101ConfigSchema = z
  .strictObject({
    pairs: z.boolean().default(false),
    hands: z.union([z.literal(1), z.literal(3), z.literal(5), z.literal(7), z.literal(9), z.literal(11)]).default(5),
  })
  .default({ pairs: false, hands: 5 });
export type Okey101Config = z.output<typeof Okey101ConfigSchema>;

const tileId = z
  .number()
  .int()
  .min(0)
  .max(TILE_COUNT - 1);
const meldId = z.number().int().min(0).max(100_000);
const melds = z.array(z.array(tileId).min(2).max(14)).min(1).max(11);

export const Okey101ActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("draw") }),
  z.strictObject({ type: z.literal("discard"), tile: tileId }),
  z.strictObject({ type: z.literal("open"), melds }),
  z.strictObject({ type: z.literal("layoff"), tile: tileId, meldId }),
  z.strictObject({ type: z.literal("layNew"), melds }),
  z.strictObject({ type: z.literal("takeAndOpen"), melds }),
  z.strictObject({ type: z.literal("takeAndLayoff"), meldId }),
  z.strictObject({
    type: z.literal("finish"),
    melds: melds.optional(),
    layoffs: z
      .array(z.strictObject({ tile: tileId, meldId }))
      .max(22)
      .optional(),
    discard: tileId,
  }),
]) satisfies z.ZodType<Okey101Action>;

export const UNOPENED_PENALTY = 202;

export interface TableMeld {
  id: number;
  owner: number;
  kind: "run" | "set" | "pairs";
  tiles: number[];
  /** First position of a run (14 = a 1 after 13); null for sets and pairs. */
  start: number | null;
}

export interface Okey101State {
  variant: "okey-101";
  config: Okey101Config;
  seatCount: number;
  teams: (number | null)[];
  /** "discard" covers the whole post-draw part of a turn: table actions, then the discard. */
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
  table: TableMeld[];
  nextMeldId: number;
  opened: (null | "melds" | "pairs")[];
  /** True once the seat to act has opened during the current turn (finishing then is elden bitme). */
  openedThisTurn: boolean;
  scores: number[];
  lastHand: OkeyLastHand | null;
  lastPenalty: Okey101Penalty | null;
}

type Outcome = { check: RuleCheck; events: EngineEvent[]; handOver: boolean };

function fail(message: string, code: "ILLEGAL_ACTION" | "INVALID_STATE" = "ILLEGAL_ACTION"): Outcome {
  return { check: reject(code, message), events: [], handOver: false };
}

function startHand(state: Okey101State, rng: Rng): void {
  const deal = dealTiles(rng, state.dealer, state.seatCount, 21);
  state.indicator = deal.indicator;
  state.okey = deal.okey;
  state.racks = deal.racks;
  state.stock = deal.stock;
  state.discards = Array.from({ length: state.seatCount }, () => []);
  state.table = [];
  state.opened = Array.from({ length: state.seatCount }, () => null);
  state.openedThisTurn = false;
  state.turn = nextSeat(state.dealer, state.seatCount);
  state.phase = "discard";
  state.handNumber += 1;
}

/** The run or set shape of a table meld (null for pairs). */
export function shapeOf(meld: TableMeld, okey: TileFace): RunShape | SetShape | null {
  if (meld.kind === "set") return analyzeSet(meld.tiles, okey);
  if (meld.kind === "run" && meld.start !== null) {
    let color: RunShape["color"] = null;
    for (const t of meld.tiles) color = color ?? effectiveFace(t, okey)?.color ?? null;
    return { kind: "run", color, start: meld.start, tiles: [...meld.tiles] };
  }
  return null;
}

/** True if `tile` could be added to any run or set on the table (işlek taş). */
export function isPlayable(state: Okey101State, tile: number): boolean {
  return state.table.some((meld) => {
    const shape = shapeOf(meld, state.okey);
    return shape !== null && extendMeld(shape, tile, state.okey) !== null;
  });
}

/**
 * Lays `groups` from the seat's rack onto the table. An unopened seat must open: all runs/sets worth
 * at least 101 together, or at least 5 pairs. An opened seat lays runs/sets, and pairs too if it opened
 * with pairs. Returns a player-facing error or null.
 */
function layGroups(state: Okey101State, seat: number, groups: readonly number[][]): string | null {
  const rack = state.racks[seat] as number[];
  const remaining = without(rack, groups.flat());
  if (!remaining) return "Bu taşlar ıstakanızda yok ya da bir taş birden fazla kullanıldı.";
  const opened = state.opened[seat] ?? null;
  const shapes: { kind: TableMeld["kind"]; tiles: number[]; start: number | null; value: number }[] = [];
  for (const group of groups) {
    if (group.length === 2) {
      const pair = analyzePair(group, state.okey);
      if (!pair) return "Çift aynı iki taştan oluşmalı.";
      shapes.push({ kind: "pairs", tiles: pair.tiles, start: null, value: 0 });
      continue;
    }
    const shape = analyzeMeld(group, state.okey);
    if (!shape) return "Geçersiz per: seriler aynı renkte ardışık, perler farklı renkte aynı sayıda olmalı.";
    shapes.push({
      kind: shape.kind,
      tiles: shape.tiles,
      start: shape.kind === "run" ? shape.start : null,
      value: meldValue(shape),
    });
  }
  const pairCount = shapes.filter((s) => s.kind === "pairs").length;
  let openedNow: "melds" | "pairs" | null = null;
  if (opened === null) {
    if (pairCount > 0 && pairCount < shapes.length) return "Açarken seri/per ile çift karıştırılamaz.";
    if (pairCount > 0) {
      if (pairCount < OPEN_MIN_PAIRS) return `Çiftle açmak için en az ${OPEN_MIN_PAIRS} çift gerekir.`;
      openedNow = "pairs";
    } else {
      const total = shapes.reduce((sum, s) => sum + s.value, 0);
      if (total < OPEN_THRESHOLD) return `Açmak için perlerin toplamı en az ${OPEN_THRESHOLD} olmalı (şu an ${total}).`;
      openedNow = "melds";
    }
  } else if (opened === "melds" && pairCount > 0) {
    return "Seriyle açan oyuncu çift indiremez.";
  }
  for (const s of shapes) {
    state.table.push({ id: state.nextMeldId++, owner: seat, kind: s.kind, tiles: s.tiles, start: s.start });
  }
  state.racks[seat] = remaining;
  if (openedNow) {
    state.opened[seat] = openedNow;
    state.openedThisTurn = true;
  }
  return null;
}

/** Adds one tile from the seat's rack to a run or set on the table. Returns an error or null. */
function layOff(state: Okey101State, seat: number, tile: number, id: number): string | null {
  if (state.opened[seat] === null) return "İşlemek için önce açmalısınız.";
  const rack = state.racks[seat] as number[];
  if (!rack.includes(tile)) return "Bu taş ıstakanızda değil.";
  const meld = state.table.find((m) => m.id === id);
  if (!meld) return "Masada böyle bir per yok.";
  if (meld.kind === "pairs") return "Çiftlere taş işlenemez.";
  const shape = shapeOf(meld, state.okey);
  const extended = shape ? extendMeld(shape, tile, state.okey) : null;
  if (!extended) return "Bu taş bu pere uymuyor.";
  meld.tiles = extended.tiles;
  if (extended.kind === "run") meld.start = extended.start;
  rack.splice(rack.indexOf(tile), 1);
  return null;
}

function keepsDiscard(state: Okey101State, seat: number): string | null {
  return (state.racks[seat] ?? []).length >= 1
    ? null
    : "Atmak için ıstakanızda en az bir taş kalmalı; bitirmek için Bitir'i kullanın.";
}

function takeDiscard(state: Okey101State, seat: number): number | null {
  const pile = state.discards[previousSeat(seat, state.seatCount)] ?? [];
  const tile = pile.pop();
  if (tile === undefined) return null;
  (state.racks[seat] as number[]).push(tile);
  return tile;
}

function settleHand(
  state: Okey101State,
  finisher: number | null,
  finalDiscard: number | null,
  events: EngineEvent[],
): void {
  const okeyDiscard = finisher !== null && finalDiscard !== null && isWild(finalDiscard, state.okey);
  const elden = finisher !== null && state.openedThisTurn;
  const multiplier = (okeyDiscard ? 2 : 1) * (elden ? 2 : 1);
  const deltas = state.racks.map((rack, seat) => {
    if (seat === finisher) return -OKEY101_PENALTY * multiplier;
    const opened = state.opened[seat] ?? null;
    if (opened === null) return UNOPENED_PENALTY * multiplier;
    const left = rack.reduce((sum, t) => sum + handTileValue(t, state.okey), 0);
    return left * (opened === "pairs" ? 2 : 1) * multiplier;
  });
  state.scores = state.scores.map((s, seat) => s + (deltas[seat] ?? 0));
  const how = finisher === null ? "void" : state.opened[finisher] === "pairs" ? "pairs" : "melds";
  state.lastHand = { winner: finisher, how, deltas, okeyDiscard };
  events.push({
    type: finisher === null ? "hand_exhausted" : "finished",
    payload: { hand: state.handNumber, finisher, elden, okeyDiscard, deltas, racks: cloneJson(state.racks) },
  });
}

function discardTile(state: Okey101State, seat: number, tile: number): Outcome {
  const rack = state.racks[seat] as number[];
  if (!rack.includes(tile)) return fail("Bu taş ıstakanızda değil.");
  const events: EngineEvent[] = [];
  const wasOpened = state.opened[seat] !== null;
  rack.splice(rack.indexOf(tile), 1);
  (state.discards[seat] as number[]).push(tile);
  if (rack.length === 0) {
    if (!wasOpened) return fail("Bitirmek için açmış olmalısınız.");
    settleHand(state, seat, tile, events);
    return { check: ALLOWED, events, handOver: true };
  }
  events.push({ type: "discarded", payload: { seat, tile } });
  const reason = isWild(tile, state.okey) ? "okey" : wasOpened && isPlayable(state, tile) ? "islek" : null;
  if (reason) {
    state.scores[seat] = (state.scores[seat] ?? 0) + OKEY101_PENALTY;
    state.lastPenalty = { seat, reason, hand: state.handNumber };
    events.push({ type: "penalty", payload: { seat, reason, points: OKEY101_PENALTY } });
  }
  if (state.stock.length === 0) {
    settleHand(state, null, null, events);
    return { check: ALLOWED, events, handOver: true };
  }
  state.turn = nextSeat(seat, state.seatCount);
  state.phase = "draw";
  state.openedThisTurn = false;
  return { check: ALLOWED, events, handOver: false };
}

/** Validates and performs an action on `state` (mutating it). Callers validate on a copy. */
export function perform(state: Okey101State, seat: number, action: Okey101Action): Outcome {
  if (state.phase === "complete") return fail("Oyun bitti.", "INVALID_STATE");
  if (seat !== state.turn) return { check: reject("NOT_YOUR_TURN", "Sıra sizde değil."), events: [], handOver: false };
  const ok = (events: EngineEvent[]): Outcome => ({ check: ALLOWED, events, handOver: false });
  const isDrawAction = action.type === "draw" || action.type === "takeAndOpen" || action.type === "takeAndLayoff";
  if (isDrawAction && state.phase !== "draw") return fail("Bu tur taşınızı zaten aldınız.");
  if (!isDrawAction && state.phase !== "discard")
    return fail("Önce desteden taş çekin ya da yandaki taşı kullanarak alın.");

  switch (action.type) {
    case "draw": {
      const tile = state.stock.pop();
      if (tile === undefined) return fail("Destede taş kalmadı.");
      (state.racks[seat] as number[]).push(tile);
      state.phase = "discard";
      return ok([{ type: "drew", payload: { seat, tile } }]);
    }
    case "takeAndOpen": {
      const tile = takeDiscard(state, seat);
      if (tile === null) return fail("Alınacak atılmış taş yok.");
      if (!action.melds.flat().includes(tile))
        return fail("Yandan aldığınız taşı indirdiğiniz perlerde kullanmalısınız.");
      const error = layGroups(state, seat, action.melds) ?? keepsDiscard(state, seat);
      if (error) return fail(error);
      state.phase = "discard";
      return ok([{ type: "took_and_laid", payload: { seat, tile, melds: action.melds } }]);
    }
    case "takeAndLayoff": {
      const tile = takeDiscard(state, seat);
      if (tile === null) return fail("Alınacak atılmış taş yok.");
      const error = layOff(state, seat, tile, action.meldId) ?? keepsDiscard(state, seat);
      if (error) return fail(error);
      state.phase = "discard";
      return ok([{ type: "took_and_laid_off", payload: { seat, tile, meldId: action.meldId } }]);
    }
    case "open":
    case "layNew": {
      if (action.type === "open" && state.opened[seat] !== null) return fail("Zaten açtınız; yeni per indirin.");
      if (action.type === "layNew" && state.opened[seat] === null)
        return fail("Yeni per indirmek için önce açmalısınız.");
      const error = layGroups(state, seat, action.melds) ?? keepsDiscard(state, seat);
      if (error) return fail(error);
      return ok([{ type: action.type === "open" ? "opened" : "laid", payload: { seat, melds: action.melds } }]);
    }
    case "layoff": {
      const error = layOff(state, seat, action.tile, action.meldId) ?? keepsDiscard(state, seat);
      if (error) return fail(error);
      return ok([{ type: "laid_off", payload: { seat, tile: action.tile, meldId: action.meldId } }]);
    }
    case "discard":
      return discardTile(state, seat, action.tile);
    case "finish": {
      if (action.melds && action.melds.length > 0) {
        const error = layGroups(state, seat, action.melds);
        if (error) return fail(error);
      }
      for (const layoff of action.layoffs ?? []) {
        const error = layOff(state, seat, layoff.tile, layoff.meldId);
        if (error) return fail(error);
      }
      const rack = state.racks[seat] as number[];
      if (rack.length !== 1 || rack[0] !== action.discard) {
        return fail("Bitirmek için atılacak taş dışında bütün taşları indirmelisiniz.");
      }
      if (state.opened[seat] === null) return fail("Bitirmek için açmış olmalısınız.");
      return discardTile(state, seat, action.discard);
    }
  }
}

export const okey101Game = defineGame<
  Okey101Config,
  Okey101State,
  Okey101Action,
  Okey101PlayerView,
  Okey101SpectatorView
>({
  id: "okey-101",
  minPlayers: 4,
  maxPlayers: 4,
  configSchema: Okey101ConfigSchema,
  actionSchema: Okey101ActionSchema,

  checkSeats(_config, seatCount) {
    return seatCount === SEAT_COUNT ? null : "101 Okey 4 oyuncuyla oynanır.";
  },

  assignTeams(config, seatCount) {
    return config.pairs ? oppositePartners(seatCount) : Array.from({ length: seatCount }, () => null);
  },

  setup({ seats, config, rng }) {
    const state: Okey101State = {
      variant: "okey-101",
      config,
      seatCount: seats.length,
      teams: seats.map((s) => s.team),
      phase: "discard",
      dealer: rng.int(seats.length),
      turn: 0,
      handNumber: 0,
      indicator: 0,
      okey: { color: 0, n: 1 },
      stock: [],
      racks: [],
      discards: [],
      table: [],
      nextMeldId: 1,
      opened: [],
      openedThisTurn: false,
      scores: seats.map(() => 0),
      lastHand: null,
      lastPenalty: null,
    };
    startHand(state, rng);
    return state;
  },

  activeSeats(state) {
    return state.phase === "complete" ? [] : [state.turn];
  },

  validate(state, seat, action) {
    return perform(cloneJson(state), seat, action).check;
  },

  apply(state, seat, action, { rng }) {
    const result = perform(state, seat, action);
    if (!result.check.ok) throw new Error(`action was not validated: ${result.check.message}`);
    const events = result.events;
    if (result.handOver) {
      if (state.handNumber >= state.config.hands) {
        state.phase = "complete";
        events.push({ type: "game_completed", payload: { scores: state.scores } });
      } else {
        state.dealer = nextSeat(state.dealer, state.seatCount);
        startHand(state, rng);
        events.push({ type: "hand_dealt", payload: { hand: state.handNumber, dealer: state.dealer } });
      }
    }
    return { state, events };
  },

  outcome(state): GameOutcome | null {
    if (state.phase !== "complete") return null;
    const scores = toRecord(state.scores);
    if (state.teams.some((t) => t !== null)) {
      const teamScores = teamTotals(state.scores, state.teams);
      const best = Math.min(...Object.values(teamScores));
      return {
        winnerSeats: state.teams.flatMap((t, seat) => (t !== null && teamScores[t] === best ? [seat] : [])),
        scores,
        teamScores,
      };
    }
    const best = Math.min(...state.scores);
    return { winnerSeats: state.scores.flatMap((s, seat) => (s === best ? [seat] : [])), scores };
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

function publicView(state: Okey101State): Okey101PublicView {
  const teamed = state.teams.some((t) => t !== null);
  return {
    variant: "okey-101",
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
    table: state.table.map((m) => ({ id: m.id, owner: m.owner, kind: m.kind, tiles: [...m.tiles] })),
    opened: [...state.opened],
    scores: [...state.scores],
    teamScores: teamed ? teamTotals(state.scores, state.teams) : null,
    teams: [...state.teams],
    hands: state.config.hands,
    lastPenalty: state.lastPenalty ? { ...state.lastPenalty } : null,
  };
}
