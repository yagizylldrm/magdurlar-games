import { describe, expect, test } from "bun:test";
import { buildSeats, type Rng, SeededRng } from "@magdurlar/game-engine";
import { assertJsonRoundTrip, findKeyPaths } from "@magdurlar/game-engine/testing";
import {
  DECK_SIZE,
  type FixtureAction,
  type FixtureConfig,
  FixtureConfigSchema,
  type FixtureState,
  fixtureGame,
} from "../src/index.ts";

const game = fixtureGame;

function setup(seatCount: number, config: Partial<FixtureConfig> = {}, seed = 1) {
  const cfg = FixtureConfigSchema.parse(config);
  const seats = buildSeats(
    game as never,
    cfg,
    Array.from({ length: seatCount }, (_, i) => i),
  );
  const rng = new SeededRng(seed);
  return { state: game.setup({ seats, config: cfg, rng }), rng, cfg };
}

function legalActions(state: FixtureState, seat: number): FixtureAction[] {
  const candidates: FixtureAction[] = [
    { type: "pass" },
    ...Array.from({ length: 9 }, (_, amount) => ({ type: "bid" as const, amount })),
    ...(state.hands[seat] ?? []).map((card) => ({ type: "play" as const, card })),
  ];
  return candidates.filter((a) => game.validate(state, seat, a).ok);
}

function allCards(state: FixtureState): number[] {
  const played = state.trick.map((t) => t.card);
  return [...state.hands.flat(), ...state.deck, ...state.played, ...played];
}

/** Plays a whole game with random legal moves, checking invariants after every step. */
function playOut(state: FixtureState, rng: Rng, onStep?: (s: FixtureState) => void): FixtureState {
  let current = state;
  for (let step = 0; step < 500; step++) {
    if (game.outcome(current)) return current;
    const [seat] = game.activeSeats(current);
    expect(seat).toBeDefined();
    const actions = legalActions(current, seat as number);
    expect(actions.length).toBeGreaterThan(0);
    const action = actions[rng.int(actions.length)] as FixtureAction;
    current = game.apply(structuredClone(current), seat as number, action, { rng }).state;
    assertJsonRoundTrip(current);
    onStep?.(current);
  }
  throw new Error("game did not finish");
}

describe("fixture setup", () => {
  test("deals disjoint private hands from a full deck", () => {
    const { state } = setup(4, { handSize: 5 });
    expect(state.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
    const cards = allCards(state);
    expect(new Set(cards).size).toBe(DECK_SIZE);
    expect(cards).toHaveLength(DECK_SIZE);
    expect(state.phase).toBe("bidding");
  });

  test("seat checks enforce team size and deck capacity", () => {
    expect(game.checkSeats?.(FixtureConfigSchema.parse({ teams: true }), 3)).not.toBeNull();
    expect(game.checkSeats?.(FixtureConfigSchema.parse({ teams: true }), 4)).toBeNull();
    expect(game.checkSeats?.(FixtureConfigSchema.parse({ handSize: 8 }), 4)).toBeNull();
    expect(FixtureConfigSchema.safeParse({ handSize: 9 }).success).toBe(false);
    expect(FixtureConfigSchema.safeParse({ unknown: 1 }).success).toBe(false);
  });

  test("the same seed and moves reproduce the same game", () => {
    const run = () => {
      const { state, rng } = setup(3, { rounds: 2 }, 99);
      return playOut(state, rng);
    };
    expect(run()).toEqual(run());
  });
});

describe("full games", () => {
  const variants: [number, Partial<FixtureConfig>][] = [
    [2, { bidding: false }],
    [2, {}],
    [3, { rounds: 3, handSize: 3 }],
    [4, { teams: true }],
    [4, { teams: true, rounds: 2, bidding: false, handSize: 8 }],
  ];

  test.each(variants)("%i players %o play to completion with conserved cards and valid outcome", (seats, config) => {
    for (let seed = 1; seed <= 25; seed++) {
      const { state, rng, cfg } = setup(seats, config, seed);
      let tricksSeen = 0;
      const final = playOut(state, rng, (s) => {
        expect(new Set(allCards(s)).size).toBe(DECK_SIZE);
        tricksSeen = Math.max(
          tricksSeen,
          s.tricksWon.reduce((a, b) => a + b, 0),
        );
      });
      const outcome = game.outcome(final);
      expect(outcome).not.toBeNull();
      expect(final.roundResults).toHaveLength(cfg.rounds);
      expect(game.activeSeats(final)).toEqual([]);
      expect(outcome?.winnerSeats.length).toBeGreaterThan(0);
      const best = Math.max(...final.scores);
      if (cfg.teams) {
        const teamScores = outcome?.teamScores ?? {};
        const winningTeam = final.teams[outcome?.winnerSeats[0] as number] as number;
        expect(teamScores[winningTeam]).toBe(Math.max(...Object.values(teamScores)));
        expect(
          outcome?.winnerSeats.every(
            (s) => final.teams[s] === winningTeam || teamScores[final.teams[s] as number] === teamScores[winningTeam],
          ),
        ).toBe(true);
      } else {
        expect(outcome?.winnerSeats.every((s) => final.scores[s] === best)).toBe(true);
      }
    }
  });

  test("scores tricks and settles contracts", () => {
    const { state } = setup(2, { handSize: 2, bidding: true }, 5);
    state.hands = [
      [30, 31],
      [0, 1],
    ];
    state.deck = state.deck.filter((c) => ![30, 31, 0, 1].includes(c));
    state.auction = {
      order: [0, 1],
      cursor: 0,
      passed: [],
      highestBid: null,
      highestSeat: null,
      minBid: 1,
      maxBid: 2,
      done: false,
    };
    let s = state;
    const step = (seat: number, action: FixtureAction) => {
      expect(game.validate(s, seat, action)).toEqual({ ok: true });
      s = game.apply(structuredClone(s), seat, action, { rng: new SeededRng(1) }).state;
    };
    step(0, { type: "bid", amount: 2 });
    expect(s.contract).toEqual({ seat: 0, bid: 2 });
    step(0, { type: "play", card: 30 });
    step(1, { type: "play", card: 0 });
    step(0, { type: "play", card: 31 });
    step(1, { type: "play", card: 1 });
    expect(s.phase).toBe("complete");
    expect(s.scores).toEqual([4, 0]);
    expect(game.outcome(s)?.winnerSeats).toEqual([0]);
  });

  test("rejects illegal moves", () => {
    const { state } = setup(2, { bidding: false });
    const other = state.hands[1]?.[0] as number;
    expect(game.validate(state, 0, { type: "play", card: other }).ok).toBe(false);
    expect(game.validate(state, 1, { type: "play", card: other })).toMatchObject({ ok: false, code: "NOT_YOUR_TURN" });
    expect(game.validate(state, 0, { type: "bid", amount: 1 }).ok).toBe(false);
  });
});

describe("hidden information", () => {
  test("player views contain only their own hand; spectators see no hand; nobody sees the deck", () => {
    for (const seats of [2, 3, 4]) {
      const { state, rng } = setup(seats, { handSize: 4 }, seats);
      playOut(state, rng, (s) => {
        for (let seat = 0; seat < seats; seat++) {
          const view = game.projectForPlayer(s, seat);
          expect(view.hand).toEqual(s.hands[seat] ?? []);
          expect(findKeyPaths(view, "hands")).toEqual([]);
          expect(findKeyPaths(view, "deck")).toEqual([]);
          expect(findKeyPaths(view, "hand")).toEqual(["$.hand"]);
        }
        const spectator = game.projectForSpectator(s);
        expect(findKeyPaths(spectator, "hand")).toEqual([]);
        expect(findKeyPaths(spectator, "hands")).toEqual([]);
        expect(findKeyPaths(spectator, "deck")).toEqual([]);
      });
    }
  });

  test("non-interference: changing others' hands or the deck never changes a player's view", () => {
    const rng = new SeededRng(1234);
    for (let trial = 0; trial < 200; trial++) {
      const seats = 2 + rng.int(3);
      const { state } = setup(seats, { handSize: 3 }, trial + 1);
      const viewer = rng.int(seats);
      const before = JSON.stringify(game.projectForPlayer(state, viewer));
      const spectatorBefore = JSON.stringify(game.projectForSpectator(state));
      // Swap every hidden card (others' hands + deck) for a random permutation of the same hidden set.
      const hiddenOwners = state.hands.map((_, seat) => seat).filter((s) => s !== viewer);
      const hidden = [...hiddenOwners.flatMap((s) => state.hands[s] ?? []), ...state.deck];
      const shuffled = rng.shuffle(hidden);
      const mutated = structuredClone(state);
      let cursor = 0;
      for (const s of hiddenOwners) {
        const size = mutated.hands[s]?.length ?? 0;
        mutated.hands[s] = shuffled.slice(cursor, cursor + size).sort((a, b) => a - b);
        cursor += size;
      }
      mutated.deck = shuffled.slice(cursor);
      expect(JSON.stringify(game.projectForPlayer(mutated, viewer))).toBe(before);
      expect(JSON.stringify(game.projectForSpectator(mutated))).toBe(spectatorBefore);
    }
  });
});
