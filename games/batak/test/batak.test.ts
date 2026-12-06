import { describe, expect, test } from "bun:test";
import { assertJsonRoundTrip, collectLeaves, findKeyPaths, SeededRng } from "@magdurlar/game-engine/testing";
import type { BatakPlayerView, BatakSpectatorView } from "@magdurlar/shared/games/batak";
import { type CardCode, isCardCode, standardDeck } from "@magdurlar/shared/games/cards";
import { type BatakAction, BatakActionSchema, type BatakState, playRule, trickWinner } from "../src/index.ts";
import { activeSeat, GAMES, type Game, legalActions, newGame, playingState, step } from "./helpers.ts";

const [IHALELI, ESLI] = [GAMES[0]?.game as Game, GAMES[1]?.game as Game];

function c(...codes: string[]): CardCode[] {
  return codes as CardCode[];
}
function trickOf(...entries: [number, string][]): { seat: number; card: CardCode }[] {
  return entries.map(([seat, card]) => ({ seat, card: card as CardCode }));
}

describe("config and setup", () => {
  test("defaults, accepted values and invalid configs", () => {
    for (const { game } of GAMES) {
      expect(game.configSchema.parse(undefined)).toEqual({ hands: 8 });
      expect(game.configSchema.parse({})).toEqual({ hands: 8 });
      for (const hands of [4, 8, 12] as const) expect(game.configSchema.parse({ hands })).toEqual({ hands });
      for (const bad of [{ hands: 5 }, { hands: 0 }, { hands: "8" }, { hands: 8, extra: 1 }, { hands: null }, 3]) {
        expect(game.configSchema.safeParse(bad).success).toBe(false);
      }
      expect(game.checkSeats?.({ hands: 8 }, 3)).not.toBeNull();
      expect(game.checkSeats?.({ hands: 8 }, 4)).toBeNull();
    }
  });

  test("ids and seat counts", () => {
    expect([IHALELI.id, IHALELI.minPlayers, IHALELI.maxPlayers]).toEqual(["ihaleli-batak", 4, 4]);
    expect([ESLI.id, ESLI.minPlayers, ESLI.maxPlayers]).toEqual(["esli-batak", 4, 4]);
    expect(IHALELI.meta).toBeUndefined();
    expect(IHALELI.assignTeams?.({ hands: 8 }, 4)).toEqual([null, null, null, null]);
    expect(ESLI.assignTeams?.({ hands: 8 }, 4)).toEqual([0, 1, 0, 1]);
  });

  test("setup deals 13 cards to each seat from one 52-card deck; bidding starts after the dealer", () => {
    for (const { game } of GAMES) {
      const { state } = newGame(game, 7);
      expect(state.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
      expect([...state.hands.flat()].sort()).toEqual([...standardDeck()].sort());
      expect(state.phase).toBe("bidding");
      expect(state.turn).toBe((state.dealer + 1) % 4);
      expect(state.auction?.order[0]).toBe((state.dealer + 1) % 4);
      expect(state.auction?.minBid).toBe(game.id === "ihaleli-batak" ? 5 : 7);
      expect(state.auction?.maxBid).toBe(13);
    }
  });

  test("the first dealer is random across seeds and rotates by one each hand", () => {
    const dealers = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) dealers.add(newGame(IHALELI, seed).state.dealer);
    expect(dealers.size).toBe(4);
    const { state, rng } = newGame(IHALELI, 3, { hands: 4 });
    const result = finishedHandState(IHALELI, state, rng);
    expect(result.handNumber).toBe(2);
    expect(result.dealer).toBe((state.dealer + 1) % 4);
    expect(result.turn).toBe((result.dealer + 1) % 4);
  });
});

/** Plays one hand to the end with the first legal action each time. */
function finishedHandState(game: Game, start: BatakState, rng: SeededRng): BatakState {
  let state = start;
  const hand = state.handNumber;
  while (state.handNumber === hand && state.phase !== "complete") {
    const legal = legalActions(state);
    if (!legal) break;
    const action = legal.actions[0] as BatakAction;
    state = step(game, state, legal.seat, action, rng);
  }
  return state;
}

describe("auction", () => {
  test("seats bid in rotation from the seat after the dealer; passing is final", () => {
    const { state, rng } = newGame(IHALELI, 5);
    const first = (state.dealer + 1) % 4;
    let s = step(IHALELI, state, first, { type: "bid", amount: 5 }, rng);
    const second = (first + 1) % 4;
    expect(activeSeat(IHALELI, s)).toBe(second);
    s = step(IHALELI, s, second, { type: "pass" }, rng);
    const third = (first + 2) % 4;
    s = step(IHALELI, s, third, { type: "bid", amount: 6 }, rng);
    const fourth = (first + 3) % 4;
    s = step(IHALELI, s, fourth, { type: "pass" }, rng);
    // second has passed for good: the turn skips it and returns to first.
    expect(activeSeat(IHALELI, s)).toBe(first);
    expect(IHALELI.validate(s, second, { type: "bid", amount: 9 }).ok).toBe(false);
    s = step(IHALELI, s, first, { type: "pass" }, rng);
    expect(s.phase).toBe("trump");
    expect(s.contract).toEqual({ seat: third, bid: 6 });
  });

  test("limits: minimum per variant, maximum 13, strictly higher than the current bid", () => {
    for (const [game, min] of [
      [IHALELI, 5],
      [ESLI, 7],
    ] as const) {
      const { state } = newGame(game, 2);
      const seat = state.turn;
      expect(game.validate(state, seat, { type: "bid", amount: min - 1 }).ok).toBe(false);
      expect(game.validate(state, seat, { type: "bid", amount: 14 }).ok).toBe(false);
      expect(game.validate(state, seat, { type: "bid", amount: min }).ok).toBe(true);
      expect(game.validate(state, seat, { type: "bid", amount: 13 }).ok).toBe(true);
      const afterBid = step(game, state, seat, { type: "bid", amount: min + 1 }, new SeededRng(1));
      const next = afterBid.turn;
      expect(game.validate(afterBid, next, { type: "bid", amount: min + 1 }).ok).toBe(false);
      expect(game.validate(afterBid, next, { type: "bid", amount: min }).ok).toBe(false);
      expect(game.validate(afterBid, next, { type: "bid", amount: min + 2 }).ok).toBe(true);
    }
  });

  test("a bid of 13 ends the auction at once", () => {
    const { state, rng } = newGame(ESLI, 4);
    const seat = state.turn;
    const s = step(ESLI, state, seat, { type: "bid", amount: 13 }, rng);
    expect(s.phase).toBe("trump");
    expect(s.contract).toEqual({ seat, bid: 13 });
  });

  test("when everyone else passes, the last seat must bid the minimum", () => {
    for (const [game, min] of [
      [IHALELI, 5],
      [ESLI, 7],
    ] as const) {
      const { state, rng } = newGame(game, 6);
      let s = state;
      for (let i = 0; i < 3; i++) s = step(game, s, s.turn, { type: "pass" }, rng);
      const last = s.turn;
      const refused = game.validate(s, last, { type: "pass" });
      expect(refused).toMatchObject({ ok: false, code: "ILLEGAL_ACTION" });
      expect(game.validate(s, last, { type: "bid", amount: min - 1 }).ok).toBe(false);
      s = step(game, s, last, { type: "bid", amount: min }, rng);
      expect(s.contract).toEqual({ seat: last, bid: min });
      expect(s.phase).toBe("trump");
    }
  });

  test("a bid followed by three passes ends the auction", () => {
    const { state, rng } = newGame(IHALELI, 8);
    let s = step(IHALELI, state, state.turn, { type: "bid", amount: 7 }, rng);
    for (let i = 0; i < 3; i++) s = step(IHALELI, s, s.turn, { type: "pass" }, rng);
    expect(s.phase).toBe("trump");
    expect(s.contract?.bid).toBe(7);
  });

  test("out-of-turn bids and plays during the auction are rejected in Turkish", () => {
    const { state } = newGame(IHALELI, 9);
    const other = (state.turn + 1) % 4;
    const bid = IHALELI.validate(state, other, { type: "bid", amount: 5 });
    expect(bid).toMatchObject({ ok: false, code: "NOT_YOUR_TURN" });
    const low = IHALELI.validate(state, state.turn, { type: "bid", amount: 2 });
    const play = IHALELI.validate(state, state.turn, { type: "play", card: state.hands[state.turn]?.[0] as CardCode });
    const trump = IHALELI.validate(state, state.turn, { type: "trump", suit: "S" });
    for (const r of [bid, low, play, trump]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/[ıİşğüöçŞĞÜÖÇ]|ihale|İhale|Sıra|sıra|koz/);
    }
  });
});

describe("trump selection", () => {
  test("the winning bidder names trumps and leads; nobody else may", () => {
    const { state, rng } = newGame(IHALELI, 11);
    let s = step(IHALELI, state, state.turn, { type: "bid", amount: 6 }, rng);
    const bidder = state.turn;
    for (let i = 0; i < 3; i++) s = step(IHALELI, s, s.turn, { type: "pass" }, rng);
    expect(s.phase).toBe("trump");
    expect(activeSeat(IHALELI, s)).toBe(bidder);
    expect(IHALELI.validate(s, (bidder + 1) % 4, { type: "trump", suit: "S" })).toMatchObject({
      code: "NOT_YOUR_TURN",
    });
    const card = s.hands[bidder]?.[0] as CardCode;
    expect(IHALELI.validate(s, bidder, { type: "play", card }).ok).toBe(false);
    s = step(IHALELI, s, bidder, { type: "trump", suit: "D" }, rng);
    expect(s.phase).toBe("playing");
    expect(s.trump).toBe("D");
    expect(s.turn).toBe(bidder);
    expect(s.leadSeat).toBe(bidder);
    expect(IHALELI.validate(s, bidder, { type: "trump", suit: "S" }).ok).toBe(false);
    expect(IHALELI.validate(s, bidder, { type: "bid", amount: 9 }).ok).toBe(false);
  });
});

describe("play rules (playRule)", () => {
  test("must follow the led suit", () => {
    const rule = playRule(c("S3", "H9", "D2"), trickOf([1, "H5"]), "C", false);
    expect(rule.legal).toEqual(c("H9"));
  });

  test("must beat the highest led-suit card when able (yükseltme)", () => {
    const rule = playRule(c("H3", "H9", "H12"), trickOf([1, "H8"], [2, "H4"]), "S", false);
    expect(rule.legal).toEqual(c("H9", "H12"));
    expect(rule.reason).toMatch(/yükselt/);
  });

  test("when unable to beat, any card of the led suit is allowed", () => {
    const rule = playRule(c("H3", "H6", "D14"), trickOf([1, "H8"]), "S", false);
    expect(rule.legal).toEqual(c("H3", "H6"));
  });

  test("a trump already in the trick does not release the duty to follow suit", () => {
    const rule = playRule(c("H3", "H9", "S2"), trickOf([1, "H8"], [2, "S5"]), "S", true);
    expect(rule.legal).toEqual(c("H9"));
  });

  test("void in the led suit: must play a trump if any", () => {
    const rule = playRule(c("S3", "S9", "D2"), trickOf([1, "H5"]), "S", false);
    expect(rule.legal).toEqual(c("S3", "S9"));
  });

  test("void in the led suit: must over-trump when able", () => {
    const rule = playRule(c("S3", "S9", "S13"), trickOf([1, "H5"], [2, "S8"]), "S", true);
    expect(rule.legal).toEqual(c("S9", "S13"));
    expect(rule.reason).toMatch(/yükselt/);
  });

  test("void in the led suit: if no trump can beat the trick's trump, any trump", () => {
    const rule = playRule(c("S3", "S4", "D14"), trickOf([1, "H5"], [2, "S8"]), "S", true);
    expect(rule.legal).toEqual(c("S3", "S4"));
  });

  test("void in the led suit and no trump: anything goes", () => {
    const hand = c("D2", "D9", "C14");
    expect(playRule(hand, trickOf([1, "H5"], [2, "S8"]), "S", true).legal).toEqual(hand);
  });

  test("a led trump must be followed and beaten when able", () => {
    const rule = playRule(c("S3", "S10", "H14"), trickOf([1, "S8"]), "S", true);
    expect(rule.legal).toEqual(c("S10"));
    expect(playRule(c("H2", "D3"), trickOf([1, "S8"]), "S", true).legal).toEqual(c("H2", "D3"));
  });

  test("trump cannot be led before it is broken", () => {
    const hand = c("S3", "S9", "H2", "D5");
    const rule = playRule(hand, [], "S", false);
    expect(rule.legal).toEqual(c("H2", "D5"));
    expect(rule.reason).toMatch(/Koz kırılmadan/);
  });

  test("trump may be led once broken, or when the hand is all trumps", () => {
    const hand = c("S3", "S9", "H2");
    expect(playRule(hand, [], "S", true).legal).toEqual(hand);
    const allTrump = c("S3", "S9");
    expect(playRule(allTrump, [], "S", false).legal).toEqual(allTrump);
  });
});

describe("tricks", () => {
  test("highest led-suit card wins when no trump is played", () => {
    expect(trickWinner(trickOf([0, "H5"], [1, "H12"], [2, "D14"], [3, "H9"]), "S")).toBe(1);
  });

  test("an off-suit card never wins, even if higher", () => {
    expect(trickWinner(trickOf([0, "H5"], [1, "D14"], [2, "C14"], [3, "H6"]), "S")).toBe(3);
  });

  test("the highest trump wins over the led suit", () => {
    expect(trickWinner(trickOf([0, "H14"], [1, "S2"], [2, "S9"], [3, "H13"]), "S")).toBe(2);
  });

  test("a led trump is won by the highest trump", () => {
    expect(trickWinner(trickOf([0, "S5"], [1, "S11"], [2, "H14"], [3, "S2"]), "S")).toBe(1);
  });

  test("validate rejects illegal plays with a Turkish reason and the winner leads next", () => {
    const { state, rng } = playingState(IHALELI, {
      hands: [c("H14", "S2"), c("H5", "D3"), c("D9", "H2"), c("C4", "S3")],
      trump: "S",
      turn: 0,
      tricksWon: [0, 0, 0, 0],
    });
    expect(IHALELI.validate(state, 1, { type: "play", card: "H5" })).toMatchObject({ code: "NOT_YOUR_TURN" });
    expect(IHALELI.validate(state, 0, { type: "play", card: "D9" })).toMatchObject({ code: "ILLEGAL_ACTION" });
    const unbroken = IHALELI.validate(state, 0, { type: "play", card: "S2" });
    expect(unbroken).toMatchObject({ ok: false, code: "ILLEGAL_ACTION" });
    if (!unbroken.ok) expect(unbroken.message).toBe("Koz kırılmadan koz açamazsınız.");
    let s = step(IHALELI, state, 0, { type: "play", card: "H14" }, rng);
    expect(s.trick).toHaveLength(1);
    const follow = IHALELI.validate(s, 1, { type: "play", card: "D3" });
    expect(follow.ok).toBe(false);
    s = step(IHALELI, s, 1, { type: "play", card: "H5" }, rng);
    s = step(IHALELI, s, 2, { type: "play", card: "H2" }, rng);
    s = step(IHALELI, s, 3, { type: "play", card: "S3" }, rng); // void in hearts, trump is forced
    expect(s.trumpBroken).toBe(true);
    expect(s.tricksWon).toEqual([0, 0, 0, 1]);
    expect(s.turn).toBe(3);
    expect(s.leadSeat).toBe(3);
    expect(s.trick).toEqual([]);
    expect(s.lastTrick?.winner).toBe(3);
    expect(s.lastTrick?.cards.map((t) => t.card)).toEqual(["H14", "H5", "H2", "S3"]);
  });

  test("a card not in hand and malformed actions are rejected", () => {
    const { state } = playingState(IHALELI, { hands: [c("H14"), c("H5"), c("D9"), c("C4")] });
    expect(IHALELI.validate(state, 0, { type: "play", card: "H13" })).toMatchObject({ ok: false });
    for (const bad of [
      { type: "play", card: "X5" },
      { type: "play", card: "H1" },
      { type: "play", card: "H15" },
      { type: "play", card: 5 },
      { type: "play", card: "H5", seat: 1 },
      { type: "trump", suit: "Z" },
      { type: "bid", amount: 5.5 },
      { type: "bid" },
      { type: "pass", amount: 5 },
      { type: "nope" },
      null,
    ]) {
      expect(BatakActionSchema.safeParse(bad).success).toBe(false);
    }
    expect(BatakActionSchema.safeParse({ type: "play", card: "S14" }).success).toBe(true);
  });
});

/** Seat 3 holds S14 and wins the last trick of the hand (S2, S3, S4 already played by seats 0..2). */
function lastTrickOfHand(
  game: Game,
  opts: { contract: { seat: number; bid: number }; before: number[]; handNumber?: number; hands?: number },
) {
  return playingState(
    game,
    {
      hands: [[], [], [], c("S14")],
      trump: "H",
      trick: trickOf([0, "S2"], [1, "S3"], [2, "S4"]),
      turn: 3,
      leadSeat: 0,
      contract: opts.contract,
      tricksWon: opts.before,
      handNumber: opts.handNumber ?? 1,
    },
    { hands: opts.hands ?? 4 },
  );
}

describe("scoring", () => {
  test("İhaleli: bidder who makes the contract scores the tricks taken; the others score theirs", () => {
    const { state, rng } = lastTrickOfHand(IHALELI, { contract: { seat: 0, bid: 5 }, before: [5, 3, 4, 0] });
    const s = step(IHALELI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.handResults[0]).toMatchObject({ made: true, points: [5, 3, 4, 1] });
    expect(s.scores).toEqual([5, 3, 4, 1]);
  });

  test("İhaleli: a failed contract costs the bidder the bid; others keep their tricks", () => {
    const { state, rng } = lastTrickOfHand(IHALELI, { contract: { seat: 0, bid: 6 }, before: [5, 3, 4, 0] });
    const s = step(IHALELI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.handResults[0]).toMatchObject({ made: false, points: [-6, 3, 4, 1] });
    expect(s.scores).toEqual([-6, 3, 4, 1]);
  });

  test("İhaleli: no extra penalty for taking zero tricks", () => {
    const { state, rng } = lastTrickOfHand(IHALELI, { contract: { seat: 0, bid: 5 }, before: [0, 6, 6, 0] });
    const s = step(IHALELI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.handResults[0]?.points).toEqual([-5, 6, 6, 1]);
    const other = lastTrickOfHand(IHALELI, { contract: { seat: 1, bid: 5 }, before: [0, 6, 6, 0] });
    const t = step(IHALELI, other.state, 3, { type: "play", card: "S14" }, other.rng);
    expect(t.handResults[0]?.points).toEqual([0, 6, 6, 1]);
  });

  test("Eşli: the bidding side pools its tricks and scores them when the bid is made", () => {
    const { state, rng } = lastTrickOfHand(ESLI, { contract: { seat: 1, bid: 7 }, before: [2, 3, 3, 4] });
    const s = step(ESLI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.handResults[0]).toMatchObject({ made: true, points: [2, 3, 3, 5] });
    const outcome = ESLI.outcome({ ...s, phase: "complete" });
    expect(outcome?.teamScores).toEqual({ 0: 5, 1: 8 });
  });

  test("Eşli: a failed bid costs the side the bid, the defenders keep their tricks", () => {
    const { state, rng } = lastTrickOfHand(ESLI, { contract: { seat: 1, bid: 9 }, before: [2, 3, 3, 4] });
    const s = step(ESLI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.handResults[0]).toMatchObject({ made: false, points: [2, -9, 3, 0] });
    expect(ESLI.projectForSpectator(s).teamScores).toEqual({ 0: 5, 1: -9 });
  });

  test("Eşli: the partner of the bidder pools tricks too", () => {
    // Seat 0 bids 7; seats 0 and 2 together take 8 (3 + 5).
    const { state, rng } = lastTrickOfHand(ESLI, { contract: { seat: 0, bid: 7 }, before: [3, 2, 5, 2] });
    const s = step(ESLI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.handResults[0]).toMatchObject({ made: true, points: [3, 2, 5, 3] });
  });

  test("the hand ends in a new deal until the configured number of hands is played", () => {
    const { state, rng } = lastTrickOfHand(IHALELI, { contract: { seat: 0, bid: 5 }, before: [5, 3, 4, 0] });
    const s = step(IHALELI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.phase).toBe("bidding");
    expect(s.handNumber).toBe(2);
    expect(s.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(s.tricksWon).toEqual([0, 0, 0, 0]);
    expect(s.contract).toBeNull();
    expect(s.trump).toBeNull();
    expect(s.trumpBroken).toBe(false);
    expect(s.lastTrick?.winner).toBe(3);
    expect(IHALELI.outcome(s)).toBeNull();
  });
});

describe("outcome", () => {
  test("İhaleli: the highest total wins, ties share the win", () => {
    const { state, rng } = lastTrickOfHand(IHALELI, {
      contract: { seat: 0, bid: 5 },
      before: [5, 3, 4, 0],
      handNumber: 4,
      hands: 4,
    });
    const s = step(IHALELI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.phase).toBe("complete");
    expect(IHALELI.activeSeats(s)).toEqual([]);
    expect(IHALELI.outcome(s)).toEqual({ winnerSeats: [0], scores: { 0: 5, 1: 3, 2: 4, 3: 1 } });
    const tied = { ...s, scores: [4, 4, 1, 4] };
    expect(IHALELI.outcome(tied)?.winnerSeats).toEqual([0, 1, 3]);
  });

  test("Eşli: the higher team total wins both partners; teamScores are reported", () => {
    const { state, rng } = lastTrickOfHand(ESLI, {
      contract: { seat: 1, bid: 9 },
      before: [2, 3, 3, 4],
      handNumber: 4,
      hands: 4,
    });
    const s = step(ESLI, state, 3, { type: "play", card: "S14" }, rng);
    expect(s.phase).toBe("complete");
    const outcome = ESLI.outcome(s);
    expect(outcome).toEqual({ winnerSeats: [0, 2], scores: { 0: 2, 1: -9, 2: 3, 3: 0 }, teamScores: { 0: 5, 1: -9 } });
  });

  test("no outcome while the game is running", () => {
    for (const { game } of GAMES) expect(game.outcome(newGame(game, 1).state)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Playouts
// ---------------------------------------------------------------------------

/** One hand is at most ~20 auction steps + 1 trump + 52 plays, so 12 hands fit well under this. */
const STEP_CAP = 12 * 80;
const SEEDS = 200;

function checkInvariants(game: Game, state: BatakState): void {
  assertJsonRoundTrip(state);
  if (state.phase !== "complete") {
    const cards = [...state.hands.flat(), ...state.trick.map((t) => t.card), ...state.played];
    expect(cards.length).toBe(52);
    expect(new Set(cards).size).toBe(52);
    expect(cards.every(isCardCode)).toBe(true);
    const sizes = state.hands.map((h) => h.length);
    const played = state.trick.length;
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(played > 0 ? 1 : 0);
  }
  expect(state.tricksWon.reduce((a, b) => a + b, 0)).toBe(state.played.length / 4);
  const active = game.activeSeats(state);
  expect(active.length).toBe(state.phase === "complete" ? 0 : 1);
  for (let seat = 0; seat < 4; seat++) {
    const view = game.projectForPlayer(state, seat);
    assertJsonRoundTrip(view);
    expect(view.hand).toEqual(state.hands[seat] ?? []);
    for (const card of view.legalCards) expect(view.hand).toContain(card);
    if (state.phase === "playing" && state.turn === seat) expect(view.legalCards.length).toBeGreaterThan(0);
    else expect(view.legalCards).toEqual([]);
  }
  assertJsonRoundTrip(game.projectForSpectator(state));
}

function playout(game: Game, seed: number, hands: 4 | 8 | 12): BatakState {
  const { state: start, rng } = newGame(game, seed, { hands });
  let state = start;
  for (let steps = 0; ; steps++) {
    const legal = legalActions(state);
    if (!legal) break;
    if (steps >= STEP_CAP) throw new Error(`seed ${seed}: playout exceeded ${STEP_CAP} steps`);
    expect(game.activeSeats(state)).toEqual([legal.seat]);
    // Bias bids so that some auctions run long and some contracts get high.
    const bids = legal.actions.filter((a) => a.type === "bid");
    const pool = bids.length > 0 && rng.int(3) === 0 ? bids : legal.actions;
    const action = pool[rng.int(pool.length)] as BatakAction;
    state = step(game, state, legal.seat, action, rng);
    checkInvariants(game, state);
  }
  return state;
}

describe("seeded playouts", () => {
  // Terminates: passing is final and the forced last bid ends every auction, each hand is exactly 13 tricks,
  // and the number of hands is fixed, so no random playout can run past the cap.
  for (const { id, game } of GAMES) {
    test(`${id}: ${SEEDS} seeds finish with a consistent outcome`, () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const state = playout(game, seed, 4);
        expect(state.phase).toBe("complete");
        expect(state.handResults).toHaveLength(4);
        const outcome = game.outcome(state);
        expect(outcome).not.toBeNull();
        expect(outcome?.winnerSeats.length).toBeGreaterThan(0);
        if (id === "esli-batak") {
          expect(outcome?.teamScores).toBeDefined();
          const teams = outcome?.teamScores ?? {};
          expect(Object.values(teams).reduce((a, b) => a + b, 0)).toBe(state.scores.reduce((a, b) => a + b, 0));
        } else {
          expect(outcome?.teamScores).toBeUndefined();
        }
      }
    }, 60_000);
    test(`${id}: full-length games (8 and 12 hands) finish`, () => {
      for (let seed = 1; seed <= 5; seed++) {
        expect(playout(game, 1000 + seed, 8).handResults).toHaveLength(8);
        expect(playout(game, 2000 + seed, 12).handResults).toHaveLength(12);
      }
    });
  }
});

// ---------------------------------------------------------------------------
// Projections
// ---------------------------------------------------------------------------

/** Stops a seeded playout part-way (mid-hand, mid-trick) and returns the state. */
function midGame(game: Game, seed: number, stopAfter: number): BatakState {
  const { state: start, rng } = newGame(game, seed, { hands: 4 });
  let state = start;
  for (let i = 0; i < stopAfter; i++) {
    const legal = legalActions(state);
    if (!legal) break;
    const bids = legal.actions.filter((a) => a.type === "bid");
    const pool = bids.length > 0 && i < 3 ? bids.slice(0, 1) : legal.actions;
    state = step(game, state, legal.seat, pool[rng.int(pool.length)] as BatakAction, rng);
  }
  return state;
}

/** Reshuffles the cards of the given seats among themselves, keeping each hand's size. */
function permuteHands(state: BatakState, seats: number[], seed: number): BatakState {
  const copy = structuredClone(state);
  const rng = new SeededRng(seed);
  const sizes = seats.map((s) => copy.hands[s]?.length ?? 0);
  const pool = rng.shuffle(seats.flatMap((s) => copy.hands[s] ?? []));
  let offset = 0;
  seats.forEach((s, i) => {
    copy.hands[s] = pool.slice(offset, offset + (sizes[i] ?? 0));
    offset += sizes[i] ?? 0;
  });
  return copy;
}

describe("projections", () => {
  test("other seats and spectators never see hand fields or others' cards", () => {
    for (const { game } of GAMES) {
      for (const stop of [0, 6, 20, 41, 58]) {
        const state = midGame(game, 21, stop);
        const spectator = game.projectForSpectator(state);
        expect(findKeyPaths(spectator, "hand")).toEqual([]);
        expect(findKeyPaths(spectator, "legalCards")).toEqual([]);
        expect("seat" in spectator).toBe(false);
        const visible = new Set<unknown>([
          ...state.trick.map((t) => t.card),
          ...(state.lastTrick?.cards.map((t) => t.card) ?? []),
        ]);
        for (const leaf of collectLeaves(spectator)) {
          if (typeof leaf === "string" && isCardCode(leaf)) expect(visible.has(leaf)).toBe(true);
        }
        for (let seat = 0; seat < 4; seat++) {
          const view = game.projectForPlayer(state, seat);
          const own = new Set<string>(view.hand);
          for (const leaf of collectLeaves({ ...view, hand: [], legalCards: [] })) {
            if (typeof leaf === "string" && isCardCode(leaf)) expect(visible.has(leaf) || own.has(leaf)).toBe(true);
          }
          const raw = JSON.stringify(view);
          for (const other of [0, 1, 2, 3].filter((s) => s !== seat)) {
            for (const card of state.hands[other] ?? []) {
              if (!visible.has(card)) expect(raw.includes(`"${card}"`)).toBe(false);
            }
          }
        }
      }
    }
  });

  test("non-interference: permuting hidden hands leaves every other projection byte-identical", () => {
    for (const { game } of GAMES) {
      for (const [seed, stop] of [
        [3, 0],
        [4, 5],
        [5, 23],
        [6, 44],
        [7, 61],
      ] as const) {
        const state = midGame(game, seed, stop);
        for (let observer = 0; observer < 4; observer++) {
          const others = [0, 1, 2, 3].filter((s) => s !== observer);
          const shuffled = permuteHands(state, others, seed * 31 + observer);
          expect(JSON.stringify(game.projectForPlayer(shuffled, observer))).toBe(
            JSON.stringify(game.projectForPlayer(state, observer)),
          );
        }
        const all = permuteHands(state, [0, 1, 2, 3], seed + 99);
        expect(JSON.stringify(game.projectForSpectator(all))).toBe(JSON.stringify(game.projectForSpectator(state)));
      }
    }
  });

  test("a player view carries only that seat's hand and legal cards", () => {
    const { state } = playingState(IHALELI, {
      hands: [c("H14", "S2"), c("H5", "D3"), c("D9", "H2"), c("C4", "S3")],
      trump: "S",
    });
    const mine: BatakPlayerView = IHALELI.projectForPlayer(state, 0);
    expect(mine.seat).toBe(0);
    expect(mine.hand).toEqual(["S2", "H14"]);
    expect(mine.legalCards).toEqual(["H14"]);
    expect(IHALELI.projectForPlayer(state, 1).legalCards).toEqual([]);
    const spectator: BatakSpectatorView = IHALELI.projectForSpectator(state);
    expect(spectator.handCounts).toEqual([2, 2, 2, 2]);
    expect(spectator.trump).toBe("S");
  });

  test("the bidding view exposes auction state but never the trump before it is chosen", () => {
    const { state, rng } = newGame(ESLI, 12);
    const s = step(ESLI, state, state.turn, { type: "bid", amount: 8 }, rng);
    const view = ESLI.projectForSpectator(s);
    expect(view.phase).toBe("bidding");
    expect(view.auction).toMatchObject({ highestBid: 8, highestSeat: state.turn });
    expect(view.trump).toBeNull();
    expect(view.minBid).toBe(7);
    expect(view.teamScores).toEqual({ 0: 0, 1: 0 });
    expect(IHALELI.projectForSpectator(newGame(IHALELI, 1).state).teamScores).toBeNull();
  });
});
