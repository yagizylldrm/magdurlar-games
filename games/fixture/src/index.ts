/**
 * Test-only fixture game ("Test Oyunu"). Exists to exercise the engine: private hands (hidden
 * information), a hidden draw pile, turn order, an optional auction, optional partner teams,
 * multiple rounds, scoring and completion. Never registered in production.
 *
 * Rules: 32 cards with unique ranks 0..31. Each round deals `handSize` cards per seat. If bidding is
 * on, seats bid how many tricks they (or their team) will take. Then players each play one card per
 * trick; the highest card wins the trick and leads the next. A trick is worth 1 point. The contract
 * holder gains +bid if their side made the bid, otherwise -bid. Highest total after `rounds` wins.
 */
import {
  ALLOWED,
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
import { z } from "zod";

/** Marker used by infrastructure/scripts/check-engine-leak.ts. Do not remove. */
export const FIXTURE_MARKER = "__MAGDURLAR_GAME_FIXTURE__";

export const DECK_SIZE = 32;

export const FixtureConfigSchema = z
  .strictObject({
    handSize: z.number().int().min(1).max(8).default(4),
    rounds: z.number().int().min(1).max(5).default(1),
    bidding: z.boolean().default(true),
    teams: z.boolean().default(false),
  })
  .default({ handSize: 4, rounds: 1, bidding: true, teams: false });
export type FixtureConfig = z.output<typeof FixtureConfigSchema>;

export const FixtureActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("bid"), amount: z.number().int() }),
  z.strictObject({ type: z.literal("pass") }),
  z.strictObject({
    type: z.literal("play"),
    card: z
      .number()
      .int()
      .min(0)
      .max(DECK_SIZE - 1),
  }),
]);
export type FixtureAction = z.output<typeof FixtureActionSchema>;

export interface FixtureState {
  phase: "bidding" | "playing" | "complete";
  seatCount: number;
  config: FixtureConfig;
  teams: (number | null)[];
  round: number;
  hands: number[][];
  /** Undealt cards: hidden from everyone. */
  deck: number[];
  trick: { seat: number; card: number }[];
  /** Cards from completed tricks this round (public: they were played face up). */
  played: number[];
  turn: number;
  tricksWon: number[];
  scores: number[];
  auction: Auction | null;
  contract: { seat: number; bid: number } | null;
  roundResults: { round: number; points: number[] }[];
}

interface PublicView {
  phase: FixtureState["phase"];
  round: number;
  rounds: number;
  turn: number | null;
  handCounts: number[];
  deckCount: number;
  trick: { seat: number; card: number }[];
  tricksWon: number[];
  scores: number[];
  teams: (number | null)[];
  teamScores: Record<number, number> | null;
  auction: {
    activeSeat: number | null;
    highestBid: number | null;
    highestSeat: number | null;
    passed: number[];
  } | null;
  contract: { seat: number; bid: number } | null;
  roundResults: { round: number; points: number[] }[];
}

export interface FixturePlayerView extends PublicView {
  seat: number;
  hand: number[];
}

export type FixtureSpectatorView = PublicView;

function deal(state: FixtureState, rng: Rng): void {
  const deck = rng.shuffle(Array.from({ length: DECK_SIZE }, (_, i) => i));
  const { handSize } = state.config;
  state.hands = Array.from({ length: state.seatCount }, (_, seat) =>
    deck.slice(seat * handSize, (seat + 1) * handSize).sort((a, b) => a - b),
  );
  state.deck = deck.slice(state.seatCount * handSize);
  state.trick = [];
  state.played = [];
  state.tricksWon = Array.from({ length: state.seatCount }, () => 0);
  state.contract = null;
  const first = (state.round - 1) % state.seatCount;
  if (state.config.bidding) {
    state.phase = "bidding";
    state.auction = createAuction({ order: rotation(first, state.seatCount), minBid: 1, maxBid: handSize });
    state.turn = first;
  } else {
    state.phase = "playing";
    state.auction = null;
    state.turn = first;
  }
}

function sideTricks(state: FixtureState, seat: number): number {
  const team = state.teams[seat];
  if (team === null || team === undefined) return state.tricksWon[seat] ?? 0;
  return state.tricksWon.reduce((sum, t, s) => (state.teams[s] === team ? sum + t : sum), 0);
}

function finishRound(state: FixtureState, events: EngineEvent[], rng: Rng): void {
  const points = [...state.tricksWon];
  if (state.contract) {
    const made = sideTricks(state, state.contract.seat) >= state.contract.bid;
    points[state.contract.seat] =
      (points[state.contract.seat] ?? 0) + (made ? state.contract.bid : -state.contract.bid);
    events.push({ type: "contract_settled", payload: { seat: state.contract.seat, bid: state.contract.bid, made } });
  }
  state.scores = state.scores.map((s, seat) => s + (points[seat] ?? 0));
  state.roundResults.push({ round: state.round, points });
  events.push({ type: "round_finished", payload: { round: state.round, points } });
  if (state.round >= state.config.rounds) {
    state.phase = "complete";
    state.auction = null;
    events.push({ type: "game_completed", payload: { scores: state.scores } });
    return;
  }
  state.round += 1;
  deal(state, rng);
  events.push({ type: "round_dealt", payload: { round: state.round } });
}

function publicView(state: FixtureState): PublicView {
  const teamed = state.teams.some((t) => t !== null);
  return {
    phase: state.phase,
    round: state.round,
    rounds: state.config.rounds,
    turn: state.phase === "complete" ? null : state.turn,
    handCounts: state.hands.map((h) => h.length),
    deckCount: state.deck.length,
    trick: state.trick.map((t) => ({ ...t })),
    tricksWon: [...state.tricksWon],
    scores: [...state.scores],
    teams: [...state.teams],
    teamScores: teamed ? teamTotals(state.scores, state.teams) : null,
    auction: state.auction
      ? {
          activeSeat: auctionActiveSeat(state.auction),
          highestBid: state.auction.highestBid,
          highestSeat: state.auction.highestSeat,
          passed: [...state.auction.passed],
        }
      : null,
    contract: state.contract ? { ...state.contract } : null,
    roundResults: state.roundResults.map((r) => ({ round: r.round, points: [...r.points] })),
  };
}

export const fixtureGame = defineGame<
  FixtureConfig,
  FixtureState,
  FixtureAction,
  FixturePlayerView,
  FixtureSpectatorView
>({
  id: "fixture",
  minPlayers: 2,
  maxPlayers: 4,
  meta: {
    name: "Test Oyunu",
    description: "Motoru doğrulamak için basit bir kart oyunu (yalnızca test ortamı).",
    category: "card",
    teams: true,
  },
  configSchema: FixtureConfigSchema,
  actionSchema: FixtureActionSchema,

  checkSeats(config, seatCount) {
    if (config.teams && seatCount !== 4) return "Takımlı oyun için 4 oyuncu gerekir.";
    if (seatCount * config.handSize > DECK_SIZE) return "Bu el boyutu için oyuncu sayısı fazla.";
    return null;
  },

  assignTeams(config, seatCount) {
    return config.teams ? oppositePartners(seatCount) : Array.from({ length: seatCount }, () => null);
  },

  setup({ seats, config, rng }) {
    const state: FixtureState = {
      phase: "playing",
      seatCount: seats.length,
      config,
      teams: seats.map((s) => s.team),
      round: 1,
      hands: [],
      deck: [],
      trick: [],
      played: [],
      turn: 0,
      tricksWon: [],
      scores: seats.map(() => 0),
      auction: null,
      contract: null,
      roundResults: [],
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
    if (state.phase === "bidding") {
      if (action.type === "play" || !state.auction) return reject("ILLEGAL_ACTION", "Önce ihale tamamlanmalı.");
      return validateBid(state.auction, seat, action);
    }
    if (action.type !== "play") return reject("ILLEGAL_ACTION", "İhale bitti; kart oynayın.");
    if (seat !== state.turn) return reject("NOT_YOUR_TURN", "Sıra sizde değil.");
    if (!state.hands[seat]?.includes(action.card)) return reject("ILLEGAL_ACTION", "Bu kart elinizde değil.");
    return ALLOWED;
  },

  apply(state, seat, action, { rng }) {
    const events: EngineEvent[] = [];
    if (state.phase === "bidding" && state.auction && action.type !== "play") {
      applyBid(state.auction, seat, action);
      events.push({
        type: action.type === "pass" ? "passed" : "bid",
        payload: { seat, ...(action.type === "bid" ? { amount: action.amount } : {}) },
      });
      if (state.auction.done) {
        const winner = state.auction.highestSeat as number;
        state.contract = { seat: winner, bid: state.auction.highestBid as number };
        state.phase = "playing";
        state.turn = winner;
        events.push({ type: "contract", payload: { ...state.contract } });
      } else {
        state.turn = auctionActiveSeat(state.auction) ?? state.turn;
      }
      return { state, events };
    }
    if (action.type !== "play") throw new Error("unexpected action");
    const hand = state.hands[seat] as number[];
    hand.splice(hand.indexOf(action.card), 1);
    state.trick.push({ seat, card: action.card });
    events.push({ type: "card_played", payload: { seat, card: action.card } });
    if (state.trick.length < state.seatCount) {
      state.turn = nextSeat(seat, state.seatCount);
      return { state, events };
    }
    const winning = state.trick.reduce((best, t) => (t.card > best.card ? t : best));
    state.tricksWon[winning.seat] = (state.tricksWon[winning.seat] ?? 0) + 1;
    events.push({ type: "trick_won", payload: { seat: winning.seat, cards: state.trick.map((t) => t.card) } });
    state.played.push(...state.trick.map((t) => t.card));
    state.trick = [];
    state.turn = winning.seat;
    if (state.hands.every((h) => h.length === 0)) finishRound(state, events, rng);
    return { state, events };
  },

  outcome(state): GameOutcome | null {
    if (state.phase !== "complete") return null;
    const teamed = state.teams.some((t) => t !== null);
    if (teamed) {
      const teamScores = teamTotals(state.scores, state.teams);
      const winningTeams = leaders(teamScores);
      return {
        winnerSeats: state.teams.flatMap((t, seat) => (t !== null && winningTeams.includes(t) ? [seat] : [])),
        scores: toRecord(state.scores),
        teamScores,
      };
    }
    return { winnerSeats: leaders(toRecord(state.scores)), scores: toRecord(state.scores) };
  },

  projectForPlayer(state, seat) {
    return { ...publicView(state), seat, hand: [...(state.hands[seat] ?? [])] };
  },

  projectForSpectator(state) {
    return publicView(state);
  },
});
