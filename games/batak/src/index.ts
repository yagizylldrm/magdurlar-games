/**
 * İhaleli ve Eşli Batak (ihaleli-batak, esli-batak). Server-only game rules: four seats, a 52-card deck,
 * an auction for the right to name trumps, then 13 tricks per hand with strict Turkish-style obligations
 * (follow suit, beat, trump, over-trump). Rule variants are listed in docs/games/batak.md.
 */
import {
  ALLOWED,
  type AnyGameDefinition,
  type Auction,
  applyBid,
  auctionActiveSeat,
  createAuction,
  defineGame,
  type EngineEvent,
  type GameOutcome,
  leaders,
  nextSeat,
  oppositePartners,
  type Rng,
  type RuleCheck,
  reject,
  rotation,
  teamTotals,
  toRecord,
  validateBid,
} from "@magdurlar/game-engine";
import {
  BATAK_DEFAULT_HANDS,
  BATAK_MAX_BID,
  BATAK_MIN_BID,
  type BatakAction,
  type BatakConfig,
  type BatakHandResult,
  type BatakPlayerView,
  type BatakSpectatorView,
  type BatakTrickCard,
  type BatakVariant,
} from "@magdurlar/shared/games/batak";
import {
  type CardCode,
  compareForHand,
  isCardCode,
  rankOf,
  SUIT_LABEL,
  type Suit,
  standardDeck,
  suitOf,
} from "@magdurlar/shared/games/cards";
import { z } from "zod";

/** Marker used by infrastructure/scripts/check-engine-leak.ts. Do not remove. */
export const BATAK_MARKER = "__MAGDURLAR_GAME_BATAK__";

export const SEAT_COUNT = 4;
export const TRICKS_PER_HAND = 13;

export const BatakConfigSchema = z
  .strictObject({
    hands: z.union([z.literal(4), z.literal(8), z.literal(12)]).default(BATAK_DEFAULT_HANDS),
  })
  .default({ hands: BATAK_DEFAULT_HANDS });

const cardSchema = z.custom<CardCode>((value) => isCardCode(value), "invalid card");

export const BatakActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("bid"), amount: z.number().int() }),
  z.strictObject({ type: z.literal("pass") }),
  z.strictObject({ type: z.literal("trump"), suit: z.enum(["S", "H", "D", "C"]) }),
  z.strictObject({ type: z.literal("play"), card: cardSchema }),
]);

export interface BatakState {
  variant: BatakVariant;
  config: BatakConfig;
  teams: (number | null)[];
  /** 1-based number of the hand being played. */
  handNumber: number;
  dealer: number;
  phase: "bidding" | "trump" | "playing" | "complete";
  hands: CardCode[][];
  /** Cards of tricks completed in this hand (public once played; kept for conservation checks). */
  played: CardCode[];
  trick: BatakTrickCard[];
  leadSeat: number;
  turn: number;
  auction: Auction | null;
  contract: { seat: number; bid: number } | null;
  trump: Suit | null;
  trumpBroken: boolean;
  lastTrick: { cards: BatakTrickCard[]; winner: number } | null;
  tricksWon: number[];
  scores: number[];
  handResults: BatakHandResult[];
}

// ---------------------------------------------------------------------------
// Card rules
// ---------------------------------------------------------------------------

export interface PlayRule {
  /** Cards the hand may play now. */
  legal: CardCode[];
  /** Turkish explanation shown when a card outside `legal` is attempted. */
  reason: string;
}

function highestRank(cards: readonly CardCode[]): number {
  return cards.reduce((best, card) => Math.max(best, rankOf(card)), 0);
}

/** Which cards `hand` may play to `trick` (cards played so far, led first) given the trump suit. */
export function playRule(
  hand: readonly CardCode[],
  trick: readonly BatakTrickCard[],
  trump: Suit,
  trumpBroken: boolean,
): PlayRule {
  const first = trick[0];
  if (!first) {
    const nonTrump = hand.filter((c) => suitOf(c) !== trump);
    if (trumpBroken || nonTrump.length === 0) return { legal: [...hand], reason: "" };
    return { legal: nonTrump, reason: "Koz kırılmadan koz açamazsınız." };
  }
  const led = suitOf(first.card);
  const ledCards = trick.map((t) => t.card).filter((c) => suitOf(c) === led);
  const follow = hand.filter((c) => suitOf(c) === led);
  if (follow.length > 0) {
    const top = highestRank(ledCards);
    const higher = follow.filter((c) => rankOf(c) > top);
    if (higher.length > 0) {
      return { legal: higher, reason: `${SUIT_LABEL[led]} rengini yükseltmek zorundasınız.` };
    }
    return { legal: follow, reason: `${SUIT_LABEL[led]} rengi oynamak zorundasınız.` };
  }
  const trumps = hand.filter((c) => suitOf(c) === trump);
  if (trumps.length > 0) {
    const trumpsInTrick = trick.map((t) => t.card).filter((c) => suitOf(c) === trump);
    if (trumpsInTrick.length > 0) {
      const higher = trumps.filter((c) => rankOf(c) > highestRank(trumpsInTrick));
      if (higher.length > 0) return { legal: higher, reason: "Kozu daha yüksek koz ile yükseltmek zorundasınız." };
    }
    return { legal: trumps, reason: "Açılan renk elinizde yok; koz oynamak zorundasınız." };
  }
  return { legal: [...hand], reason: "" };
}

/** Seat that wins a complete trick: highest trump, otherwise the highest card of the led suit. */
export function trickWinner(trick: readonly BatakTrickCard[], trump: Suit): number {
  const first = trick[0];
  if (!first) throw new Error("empty trick");
  const led = suitOf(first.card);
  const trumpCards = trick.filter((t) => suitOf(t.card) === trump);
  const pool = trumpCards.length > 0 ? trumpCards : trick.filter((t) => suitOf(t.card) === led);
  return pool.reduce((best, t) => (rankOf(t.card) > rankOf(best.card) ? t : best)).seat;
}

// ---------------------------------------------------------------------------
// Dealing and scoring
// ---------------------------------------------------------------------------

function deal(state: BatakState, rng: Rng): void {
  const deck = rng.shuffle(standardDeck());
  state.hands = Array.from({ length: SEAT_COUNT }, (_, seat) =>
    deck.slice(seat * TRICKS_PER_HAND, (seat + 1) * TRICKS_PER_HAND).sort(compareForHand),
  );
  state.played = [];
  state.trick = [];
  state.tricksWon = Array.from({ length: SEAT_COUNT }, () => 0);
  state.contract = null;
  state.trump = null;
  state.trumpBroken = false;
  state.phase = "bidding";
  const first = nextSeat(state.dealer, SEAT_COUNT);
  state.auction = createAuction({
    order: rotation(first, SEAT_COUNT),
    minBid: BATAK_MIN_BID[state.variant],
    maxBid: BATAK_MAX_BID,
  });
  state.turn = first;
  state.leadSeat = first;
}

/** Tricks taken by the side of `seat` (the seat alone in İhaleli, the partnership in Eşli). */
function sideSeats(state: BatakState, seat: number): number[] {
  const team = state.teams[seat];
  if (team === null || team === undefined) return [seat];
  return state.teams.flatMap((t, s) => (t === team ? [s] : []));
}

function scoreHand(state: BatakState, contract: { seat: number; bid: number }): BatakHandResult {
  const bidding = sideSeats(state, contract.seat);
  const sideTricks = bidding.reduce((sum, s) => sum + (state.tricksWon[s] ?? 0), 0);
  const made = sideTricks >= contract.bid;
  // Everyone scores the tricks they took, except that a failed contract costs the bidding side the bid
  // instead: the bidder carries -bid and the partner (Eşli) scores nothing, so the side total is -bid.
  const points = state.tricksWon.map((tricks, seat) => {
    if (!bidding.includes(seat) || made) return tricks;
    return seat === contract.seat ? -contract.bid : 0;
  });
  return {
    hand: state.handNumber,
    dealer: state.dealer,
    contract: { ...contract },
    trump: state.trump as Suit,
    tricks: [...state.tricksWon],
    made,
    points,
  };
}

function finishHand(state: BatakState, events: EngineEvent[], rng: Rng): void {
  const contract = state.contract as { seat: number; bid: number };
  const result = scoreHand(state, contract);
  state.scores = state.scores.map((s, seat) => s + (result.points[seat] ?? 0));
  state.handResults.push(result);
  events.push({ type: "hand_finished", payload: { ...result } });
  if (state.handNumber >= state.config.hands) {
    state.phase = "complete";
    state.auction = null;
    events.push({ type: "game_completed", payload: { scores: [...state.scores] } });
    return;
  }
  state.handNumber += 1;
  state.dealer = nextSeat(state.dealer, SEAT_COUNT);
  deal(state, rng);
  events.push({ type: "hand_dealt", payload: { hand: state.handNumber, dealer: state.dealer } });
}

// ---------------------------------------------------------------------------
// Projections
// ---------------------------------------------------------------------------

function publicView(state: BatakState): BatakSpectatorView {
  const teamed = state.teams.some((t) => t !== null);
  return {
    variant: state.variant,
    dealer: state.dealer,
    phase: state.phase,
    turn: state.phase === "complete" ? null : state.turn,
    minBid: BATAK_MIN_BID[state.variant],
    auction: state.auction
      ? {
          activeSeat: auctionActiveSeat(state.auction),
          highestBid: state.auction.highestBid,
          highestSeat: state.auction.highestSeat,
          passed: [...state.auction.passed],
        }
      : null,
    contract: state.contract ? { ...state.contract } : null,
    trump: state.trump,
    trumpBroken: state.trumpBroken,
    trick: state.trick.map((t) => ({ ...t })),
    leadSeat: state.phase === "playing" ? state.leadSeat : null,
    lastTrick: state.lastTrick
      ? { cards: state.lastTrick.cards.map((t) => ({ ...t })), winner: state.lastTrick.winner }
      : null,
    tricksWon: [...state.tricksWon],
    handCounts: state.hands.map((h) => h.length),
    scores: [...state.scores],
    teams: [...state.teams],
    teamScores: teamed ? teamTotals(state.scores, state.teams) : null,
    handResults: state.handResults.map((r) => ({
      ...r,
      contract: { ...r.contract },
      tricks: [...r.tricks],
      points: [...r.points],
    })),
    handNumber: state.handNumber,
    hands: state.config.hands,
  };
}

function legalFor(state: BatakState, seat: number): CardCode[] {
  if (state.phase !== "playing" || state.turn !== seat || state.trump === null) return [];
  return playRule(state.hands[seat] ?? [], state.trick, state.trump, state.trumpBroken).legal;
}

// ---------------------------------------------------------------------------
// Definition
// ---------------------------------------------------------------------------

const BID_MESSAGES: Readonly<Record<string, string>> = {
  "auction is over": "İhale bitti.",
  "not your turn to bid": "İhale sırası sizde değil.",
  "the last bidder must bid": "Herkes pas geçti; en az ihale tutarını söylemelisiniz.",
  "bid out of range": "İhale tutarı izin verilen aralıkta değil.",
  "bid too low": "Mevcut ihaleden yüksek bir tutar söylemelisiniz.",
};

function createBatakGame(variant: BatakVariant, id: "ihaleli-batak" | "esli-batak") {
  return defineGame<BatakConfig, BatakState, BatakAction, BatakPlayerView, BatakSpectatorView>({
    id,
    minPlayers: SEAT_COUNT,
    maxPlayers: SEAT_COUNT,
    configSchema: BatakConfigSchema,
    actionSchema: BatakActionSchema,

    checkSeats(_config, seatCount) {
      return seatCount === SEAT_COUNT ? null : "Batak dört oyuncuyla oynanır.";
    },

    assignTeams(_config, seatCount) {
      return variant === "esli" ? oppositePartners(seatCount) : Array.from({ length: seatCount }, () => null);
    },

    setup({ seats, config, rng }) {
      const state: BatakState = {
        variant,
        config,
        teams: seats.map((s) => s.team),
        handNumber: 1,
        dealer: rng.int(SEAT_COUNT),
        phase: "bidding",
        hands: [],
        played: [],
        trick: [],
        leadSeat: 0,
        turn: 0,
        auction: null,
        contract: null,
        trump: null,
        trumpBroken: false,
        lastTrick: null,
        tricksWon: [],
        scores: seats.map(() => 0),
        handResults: [],
      };
      deal(state, rng);
      return state;
    },

    activeSeats(state) {
      if (state.phase === "complete") return [];
      if (state.phase === "bidding" && state.auction) {
        const seat = auctionActiveSeat(state.auction);
        return seat === null ? [] : [seat];
      }
      return [state.turn];
    },

    validate(state, seat, action): RuleCheck {
      if (state.phase === "complete") return reject("INVALID_STATE", "Oyun bitti.");
      switch (action.type) {
        case "bid":
        case "pass": {
          if (state.phase !== "bidding" || !state.auction) return reject("ILLEGAL_ACTION", "İhale bitti.");
          const check = validateBid(state.auction, seat, action);
          if (check.ok) return check;
          return reject(check.code, BID_MESSAGES[check.message] ?? "Geçersiz ihale.");
        }
        case "trump": {
          if (state.phase !== "trump") return reject("ILLEGAL_ACTION", "Şu an koz seçilemez.");
          if (seat !== state.turn) return reject("NOT_YOUR_TURN", "Kozu ihaleyi alan oyuncu seçer.");
          return ALLOWED;
        }
        case "play": {
          if (state.phase === "bidding") return reject("ILLEGAL_ACTION", "Önce ihale tamamlanmalı.");
          if (state.phase === "trump") return reject("ILLEGAL_ACTION", "Önce koz seçilmeli.");
          if (seat !== state.turn) return reject("NOT_YOUR_TURN", "Sıra sizde değil.");
          const hand = state.hands[seat] ?? [];
          if (!hand.includes(action.card)) return reject("ILLEGAL_ACTION", "Bu kart elinizde değil.");
          const rule = playRule(hand, state.trick, state.trump as Suit, state.trumpBroken);
          if (!rule.legal.includes(action.card)) return reject("ILLEGAL_ACTION", rule.reason);
          return ALLOWED;
        }
      }
    },

    apply(state, seat, action, { rng }) {
      const events: EngineEvent[] = [];
      if (action.type === "bid" || action.type === "pass") {
        const auction = state.auction as Auction;
        applyBid(auction, seat, action);
        events.push({
          type: action.type === "pass" ? "passed" : "bid",
          payload: { seat, ...(action.type === "bid" ? { amount: action.amount } : {}) },
        });
        if (auction.done) {
          const winner = auction.highestSeat as number;
          state.contract = { seat: winner, bid: auction.highestBid as number };
          state.phase = "trump";
          state.turn = winner;
          events.push({ type: "contract", payload: { ...state.contract } });
        } else {
          state.turn = auctionActiveSeat(auction) ?? state.turn;
        }
        return { state, events };
      }
      if (action.type === "trump") {
        state.trump = action.suit;
        state.phase = "playing";
        state.leadSeat = seat;
        state.turn = seat;
        events.push({ type: "trump_chosen", payload: { seat, suit: action.suit } });
        return { state, events };
      }

      const hand = state.hands[seat] as CardCode[];
      hand.splice(hand.indexOf(action.card), 1);
      if (state.trick.length === 0) state.leadSeat = seat;
      state.trick.push({ seat, card: action.card });
      if (suitOf(action.card) === state.trump) state.trumpBroken = true;
      events.push({ type: "card_played", payload: { seat, card: action.card } });
      if (state.trick.length < SEAT_COUNT) {
        state.turn = nextSeat(seat, SEAT_COUNT);
        return { state, events };
      }
      const winner = trickWinner(state.trick, state.trump as Suit);
      state.tricksWon[winner] = (state.tricksWon[winner] ?? 0) + 1;
      state.lastTrick = { cards: state.trick.map((t) => ({ ...t })), winner };
      events.push({ type: "trick_won", payload: { seat: winner, cards: state.trick.map((t) => t.card) } });
      state.played.push(...state.trick.map((t) => t.card));
      state.trick = [];
      state.leadSeat = winner;
      state.turn = winner;
      if (state.hands.every((h) => h.length === 0)) finishHand(state, events, rng);
      return { state, events };
    },

    outcome(state): GameOutcome | null {
      if (state.phase !== "complete") return null;
      if (state.teams.some((t) => t !== null)) {
        const teamScores = teamTotals(state.scores, state.teams);
        const winning = leaders(teamScores);
        return {
          winnerSeats: state.teams.flatMap((t, seat) => (t !== null && winning.includes(t) ? [seat] : [])),
          scores: toRecord(state.scores),
          teamScores,
        };
      }
      return { winnerSeats: leaders(toRecord(state.scores)), scores: toRecord(state.scores) };
    },

    projectForPlayer(state, seat) {
      return {
        ...publicView(state),
        seat,
        hand: [...(state.hands[seat] ?? [])],
        legalCards: legalFor(state, seat),
      };
    },

    projectForSpectator(state) {
      return publicView(state);
    },
  });
}

export const ihaleliBatakGame = createBatakGame("ihaleli", "ihaleli-batak");
export const esliBatakGame = createBatakGame("esli", "esli-batak");

export type { BatakAction, BatakConfig };

/** Production definitions of this package, picked up by apps/api/src/games/production-games.ts. */
export const registration: readonly AnyGameDefinition[] = [
  ihaleliBatakGame as unknown as AnyGameDefinition,
  esliBatakGame as unknown as AnyGameDefinition,
];
