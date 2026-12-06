import type { Rng } from "@magdurlar/game-engine";
import { SeededRng } from "@magdurlar/game-engine/testing";
import { nextMinBid } from "@magdurlar/shared/games/batak";
import type { CardCode, Suit } from "@magdurlar/shared/games/cards";
import { compareForHand } from "@magdurlar/shared/games/cards";
import { type BatakAction, type BatakState, esliBatakGame, ihaleliBatakGame, playRule } from "../src/index.ts";

export type Game = typeof ihaleliBatakGame;

export const GAMES: readonly { id: "ihaleli-batak" | "esli-batak"; game: Game }[] = [
  { id: "ihaleli-batak", game: ihaleliBatakGame },
  { id: "esli-batak", game: esliBatakGame },
];

export function newGame(game: Game, seed: number, config: Record<string, unknown> = {}) {
  const rng = new SeededRng(seed);
  const parsed = game.configSchema.parse(config);
  const teams = game.assignTeams?.(parsed, 4) ?? [null, null, null, null];
  const state = game.setup({ seats: teams.map((team, seat) => ({ seat, team })), config: parsed, rng });
  return { state, rng };
}

/** Validates, then applies on a copy (the runtime hands apply a private working copy too). */
export function step(game: Game, state: BatakState, seat: number, action: BatakAction, rng: Rng): BatakState {
  const check = game.validate(state, seat, action);
  if (!check.ok) throw new Error(`rejected ${JSON.stringify(action)} by seat ${seat}: ${check.message}`);
  return game.apply(structuredClone(state), seat, action, { rng }).state;
}

export function activeSeat(game: Game, state: BatakState): number | null {
  return game.activeSeats(state)[0] ?? null;
}

/** All actions the active seat may take (bids are capped to keep auctions short). */
export function legalActions(state: BatakState): { seat: number; actions: BatakAction[] } | null {
  if (state.phase === "complete") return null;
  const seat = state.turn;
  if (state.phase === "bidding") {
    const auction = state.auction;
    if (!auction) throw new Error("bidding without auction");
    const view = {
      minBid: auction.minBid,
      auction: {
        activeSeat: seat,
        highestBid: auction.highestBid,
        highestSeat: auction.highestSeat,
        passed: auction.passed,
      },
    };
    const actions: BatakAction[] = [];
    for (let amount = nextMinBid(view); amount <= auction.maxBid; amount++) actions.push({ type: "bid", amount });
    if (!(auction.highestBid === null && auction.passed.length === 3)) actions.push({ type: "pass" });
    return { seat, actions };
  }
  if (state.phase === "trump") {
    return { seat, actions: (["S", "H", "D", "C"] as const).map((suit) => ({ type: "trump", suit })) };
  }
  const rule = playRule(state.hands[seat] ?? [], state.trick, state.trump as Suit, state.trumpBroken);
  return { seat, actions: rule.legal.map((card) => ({ type: "play", card })) };
}

/** A playing-phase state with hand-made contents. */
export function playingState(
  game: Game,
  overrides: Partial<BatakState> & { hands: CardCode[][] },
  config: Record<string, unknown> = { hands: 4 },
): { state: BatakState; rng: Rng } {
  const { state, rng } = newGame(game, 1, config);
  const next: BatakState = {
    ...state,
    phase: "playing",
    auction: null,
    contract: { seat: 0, bid: state.variant === "esli" ? 7 : 5 },
    trump: "H",
    trumpBroken: false,
    trick: [],
    turn: 0,
    leadSeat: 0,
    tricksWon: [0, 0, 0, 0],
    played: [],
    ...overrides,
  };
  next.hands = overrides.hands.map((h) => [...h].sort(compareForHand));
  return { state: next, rng };
}
