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
  toRecord,
} from "@magdurlar/game-engine";
import { ACE, type CardCode, compareForHand, JACK, rankOf, standardDeck } from "@magdurlar/shared/games/cards";
import type {
  PistiCounts,
  PistiHandBreakdown,
  PistiLastCapture,
  PistiLastHand,
  PistiPlayerView,
  PistiSpectatorView,
  PistiTargetScore,
} from "@magdurlar/shared/games/pisti";
import { z } from "zod";

export const HAND_SIZE = 4;
export const TABLE_SIZE = 4;
/** Opening table cards dealt face down under the face-up top card. */
export const FACE_DOWN = 3;
export const PISTI_POINTS = 10;
export const VALE_PISTI_POINTS = 20;
export const MAJORITY_POINTS = 3;

const DECK = standardDeck();

export const PistiConfigSchema = z
  .strictObject({
    partners: z.boolean().default(true),
    targetScore: z.union([z.literal(51), z.literal(101), z.literal(151)]).default(101),
  })
  .default({ partners: true, targetScore: 101 });
export type PistiConfig = z.output<typeof PistiConfigSchema>;

export const PistiActionSchema = z.strictObject({
  type: z.literal("play"),
  card: z.enum(DECK as [CardCode, ...CardCode[]]),
});
export type PistiActionInput = z.output<typeof PistiActionSchema>;

export interface PistiState {
  phase: "playing" | "complete";
  seatCount: number;
  partners: boolean;
  targetScore: PistiTargetScore;
  /** Side index per seat. */
  sideOfSeat: number[];
  dealer: number;
  turn: number;
  handNumber: number;
  /** Undealt cards; the next card dealt is stock[0]. Hidden. */
  stock: CardCode[];
  /** Hands per seat. Hidden except to the owner. */
  hands: CardCode[][];
  /** The pile, bottom first; the last element is the face-up top card. */
  pile: CardCode[];
  /** How many cards at the bottom of the pile are the unrevealed face-down opening cards. */
  faceDown: number;
  /** Captured cards per side in the current hand. Hidden (counts are public). */
  captured: CardCode[][];
  pistis: PistiCounts[];
  scores: number[];
  /** Seat that made the most recent capture this hand, or null. */
  lastCapturer: number | null;
  lastCapture: PistiLastCapture | null;
  lastHand: PistiLastHand | null;
}

export function sideCount(state: Pick<PistiState, "sideOfSeat">): number {
  return Math.max(...state.sideOfSeat) + 1;
}

const isVale = (card: CardCode): boolean => rankOf(card) === JACK;

/** Shuffles, lays out the opening table (resolving a Vale on top) and deals the first hands. */
function startHand(state: PistiState, rng: Rng): void {
  const deck = rng.shuffle(DECK);
  const pile = deck.slice(0, TABLE_SIZE);
  const stock = deck.slice(TABLE_SIZE);
  resolveOpeningVale(pile, stock, rng);
  state.pile = pile;
  state.stock = stock;
  state.faceDown = FACE_DOWN;
  state.hands = Array.from({ length: state.seatCount }, () => []);
  state.captured = Array.from({ length: sideCount(state) }, () => []);
  state.pistis = Array.from({ length: sideCount(state) }, () => ({ normal: 0, vale: 0 }));
  state.lastCapturer = null;
  dealHands(state);
  state.turn = nextSeat(state.dealer, state.seatCount);
}

/**
 * Variant decision: while the face-up top card is a Vale, it goes back into the stock at a uniformly
 * random position and the next stock card is turned up. The face-down cards are never inspected. Each
 * round only fails again if a Vale is turned up, so the loop ends with probability 1; the guard is a
 * defensive bound that swaps in the first non-Vale stock card (unreachable in practice).
 */
export function resolveOpeningVale(pile: CardCode[], stock: CardCode[], rng: Rng): void {
  for (let guard = 0; isVale(pile[pile.length - 1] as CardCode); guard++) {
    if (guard >= 1000) {
      const index = stock.findIndex((c) => !isVale(c));
      const top = pile.pop() as CardCode;
      pile.push(...stock.splice(index, 1, top));
      return;
    }
    const top = pile.pop() as CardCode;
    stock.splice(rng.int(stock.length + 1), 0, top);
    pile.push(stock.shift() as CardCode);
  }
}

/** Deals HAND_SIZE cards to each seat, starting with the seat after the dealer. */
function dealHands(state: PistiState): void {
  for (let round = 0; round < HAND_SIZE; round++) {
    for (let i = 1; i <= state.seatCount; i++) {
      const seat = (state.dealer + i) % state.seatCount;
      (state.hands[seat] as CardCode[]).push(state.stock.shift() as CardCode);
    }
  }
}

/** Server-side hand score: the public breakdown plus the per-card detail (kept out of projections). */
export interface HandScore extends PistiHandBreakdown {
  aces: number;
  vales: number;
  /** 2 if the side captured Sinek 2 (♣2). */
  clubTwo: number;
  /** 3 if the side captured Karo 10 (♦10). */
  diamondTen: number;
}

export function scoreHand(cards: readonly CardCode[], pistis: PistiCounts): Omit<HandScore, "majority" | "total"> {
  let aces = 0;
  let vales = 0;
  let clubTwo = 0;
  let diamondTen = 0;
  for (const card of cards) {
    const rank = rankOf(card);
    if (rank === ACE) aces += 1;
    if (rank === JACK) vales += 1;
    if (card === "C2") clubTwo = 2;
    if (card === "D10") diamondTen = 3;
  }
  return {
    cards: cards.length,
    cardPoints: aces + vales + clubTwo + diamondTen,
    aces,
    vales,
    clubTwo,
    diamondTen,
    pisti: pistis.normal * PISTI_POINTS,
    valePisti: pistis.vale * VALE_PISTI_POINTS,
  };
}

/** Score for every side; the card majority (3) goes only to a unique maximum (variant decision). */
export function handBreakdown(captured: readonly CardCode[][], pistis: readonly PistiCounts[]): HandScore[] {
  const partial = captured.map((cards, side) => scoreHand(cards, pistis[side] ?? { normal: 0, vale: 0 }));
  const best = Math.max(...partial.map((p) => p.cards));
  const unique = partial.filter((p) => p.cards === best).length === 1;
  return partial.map((p) => {
    const majority = unique && p.cards === best ? MAJORITY_POINTS : 0;
    return { ...p, majority, total: p.cardPoints + majority + p.pisti + p.valePisti };
  });
}

/** The public part of a hand score: no per-card fields. */
export function publicBreakdown(score: HandScore): PistiHandBreakdown {
  return {
    cards: score.cards,
    cardPoints: score.cardPoints,
    majority: score.majority,
    pisti: score.pisti,
    valePisti: score.valePisti,
    total: score.total,
  };
}

/** Leading side once some side has reached the target and the lead is not tied; otherwise null. */
export function winningSide(scores: readonly number[], target: number): number | null {
  const best = Math.max(...scores);
  if (best < target) return null;
  const top = scores.flatMap((s, side) => (s === best ? [side] : []));
  return top.length === 1 ? (top[0] as number) : null;
}

function finishHand(state: PistiState, events: EngineEvent[], rng: Rng): void {
  // Cards left on the table go to the last capturer (never a pişti). At least one Vale is always
  // played from a hand onto a non-empty pile (the top card is never a Vale and at most three Vales lie
  // face down), so a capture happens every hand; the dealer's side is only a defensive fallback.
  const taker = state.lastCapturer ?? state.dealer;
  if (state.pile.length > 0) {
    const side = state.sideOfSeat[taker] as number;
    (state.captured[side] as CardCode[]).push(...state.pile);
    events.push({ type: "remainder_taken", payload: { seat: taker, cards: [...state.pile] } });
    state.pile = [];
    state.faceDown = 0;
  }
  const sides = handBreakdown(state.captured, state.pistis);
  state.scores = state.scores.map((s, side) => s + (sides[side]?.total ?? 0));
  state.lastHand = { handNumber: state.handNumber, sides: sides.map(publicBreakdown) };
  events.push({ type: "hand_scored", payload: { handNumber: state.handNumber, sides, scores: [...state.scores] } });
  if (winningSide(state.scores, state.targetScore) !== null) {
    state.phase = "complete";
    events.push({ type: "game_completed", payload: { scores: [...state.scores] } });
    return;
  }
  state.handNumber += 1;
  state.dealer = nextSeat(state.dealer, state.seatCount);
  startHand(state, rng);
  events.push({ type: "hand_dealt", payload: { handNumber: state.handNumber, dealer: state.dealer } });
}

/**
 * Copies only the public breakdown fields out of stored state (never spreads it), so a stored row with
 * extra per-card fields cannot leak them; a missing subtotal is derived from the other public fields.
 */
function projectBreakdown(stored: PistiHandBreakdown): PistiHandBreakdown {
  const cardPoints =
    typeof stored.cardPoints === "number"
      ? stored.cardPoints
      : stored.total - stored.majority - stored.pisti - stored.valePisti;
  return {
    cards: stored.cards,
    cardPoints,
    majority: stored.majority,
    pisti: stored.pisti,
    valePisti: stored.valePisti,
    total: stored.total,
  };
}

function publicView(state: PistiState): PistiSpectatorView {
  return {
    phase: state.phase,
    seatCount: state.seatCount,
    partners: state.partners,
    sideOfSeat: [...state.sideOfSeat],
    targetScore: state.targetScore,
    dealer: state.dealer,
    turn: state.phase === "complete" ? null : state.turn,
    handNumber: state.handNumber,
    tableTop: state.pile.length > state.faceDown ? (state.pile[state.pile.length - 1] as CardCode) : null,
    tableCount: state.pile.length,
    faceDownCount: state.faceDown,
    stockCount: state.stock.length,
    handCounts: state.hands.map((h) => h.length),
    capturedCounts: state.captured.map((c) => c.length),
    pistis: state.pistis.map((p) => ({ ...p })),
    scores: [...state.scores],
    lastHand: state.lastHand
      ? { handNumber: state.lastHand.handNumber, sides: state.lastHand.sides.map(projectBreakdown) }
      : null,
    lastCapture: state.lastCapture ? { ...state.lastCapture } : null,
  };
}

export const pistiGame = defineGame<PistiConfig, PistiState, PistiActionInput, PistiPlayerView, PistiSpectatorView>({
  id: "pisti",
  minPlayers: 2,
  maxPlayers: 4,
  configSchema: PistiConfigSchema,
  actionSchema: PistiActionSchema,

  checkSeats(_config, seatCount) {
    return seatCount === 2 || seatCount === 4 ? null : "Pişti 2 veya 4 kişiyle oynanır.";
  },

  assignTeams(config, seatCount) {
    return config.partners && seatCount === 4
      ? oppositePartners(seatCount)
      : Array.from({ length: seatCount }, () => null);
  },

  setup({ seats, config, rng }) {
    const seatCount = seats.length;
    const partners = config.partners && seatCount === 4;
    const sideOfSeat = partners ? oppositePartners(seatCount) : Array.from({ length: seatCount }, (_, s) => s);
    const sides = Math.max(...sideOfSeat) + 1;
    const state: PistiState = {
      phase: "playing",
      seatCount,
      partners,
      targetScore: config.targetScore,
      sideOfSeat,
      // Variant decision: the first dealer is random; later hands rotate to the next seat.
      dealer: rng.int(seatCount),
      turn: 0,
      handNumber: 1,
      stock: [],
      hands: [],
      pile: [],
      faceDown: 0,
      captured: [],
      pistis: [],
      scores: Array.from({ length: sides }, () => 0),
      lastCapturer: null,
      lastCapture: null,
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
    if (action.type !== "play") return reject("ILLEGAL_ACTION", "Geçersiz hamle.");
    if (!state.hands[seat]?.includes(action.card)) return reject("ILLEGAL_ACTION", "Bu kart elinizde değil.");
    return ALLOWED;
  },

  apply(state, seat, action, { rng }) {
    const events: EngineEvent[] = [];
    const hand = state.hands[seat] as CardCode[];
    hand.splice(hand.indexOf(action.card), 1);
    const top = state.pile.length > state.faceDown ? (state.pile[state.pile.length - 1] as CardCode) : null;
    const pileBefore = state.pile.length;
    state.pile.push(action.card);
    events.push({ type: "card_played", payload: { seat, card: action.card } });

    const handOver = state.stock.length === 0 && state.hands.every((h) => h.length === 0);
    const matches = top !== null && rankOf(top) === rankOf(action.card);
    if (top !== null && (matches || isVale(action.card))) {
      const side = state.sideOfSeat[seat] as number;
      // Pişti: taking a lone matching card. Variant decision: not scored on the last card of the hand,
      // and a Vale on a lone non-Vale is a plain capture.
      let pisti: 0 | 10 | 20 = 0;
      if (pileBefore === 1 && matches && !handOver) pisti = isVale(top) ? VALE_PISTI_POINTS : PISTI_POINTS;
      const pistis = state.pistis[side] as PistiCounts;
      if (pisti === PISTI_POINTS) pistis.normal += 1;
      if (pisti === VALE_PISTI_POINTS) pistis.vale += 1;
      (state.captured[side] as CardCode[]).push(...state.pile);
      events.push({
        type: "captured",
        payload: { seat, cards: [...state.pile], pisti, voidedPisti: pileBefore === 1 && matches && handOver },
      });
      state.pile = [];
      state.faceDown = 0;
      state.lastCapturer = seat;
      state.lastCapture = { seat, pisti };
    } else {
      state.lastCapture = null;
    }

    if (state.hands.every((h) => h.length === 0)) {
      if (state.stock.length > 0) {
        dealHands(state);
        events.push({ type: "cards_dealt", payload: { stockCount: state.stock.length } });
      } else {
        finishHand(state, events, rng);
        return { state, events };
      }
    }
    state.turn = nextSeat(seat, state.seatCount);
    return { state, events };
  },

  outcome(state): GameOutcome | null {
    if (state.phase !== "complete") return null;
    const side = winningSide(state.scores, state.targetScore);
    const perSeat = state.sideOfSeat.map((s) => state.scores[s] ?? 0);
    const result: GameOutcome = {
      winnerSeats: state.sideOfSeat.flatMap((s, seat) => (s === side ? [seat] : [])),
      scores: toRecord(perSeat),
    };
    if (state.partners) result.teamScores = toRecord(state.scores);
    return result;
  },

  projectForPlayer(state, seat) {
    return { ...publicView(state), seat, hand: [...(state.hands[seat] ?? [])].sort(compareForHand) };
  },

  projectForSpectator(state) {
    return publicView(state);
  },
});
