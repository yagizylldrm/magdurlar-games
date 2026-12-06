import { describe, expect, test } from "bun:test";
import { type Rng, SeededRng } from "@magdurlar/game-engine";
import { assertJsonRoundTrip, collectLeaves, findKeyPaths } from "@magdurlar/game-engine/testing";
import { type CardCode, standardDeck } from "@magdurlar/shared/games/cards";
import type { PistiHandBreakdown } from "@magdurlar/shared/games/pisti";
import {
  handBreakdown,
  PistiActionSchema,
  PistiConfigSchema,
  type PistiState,
  pistiGame,
  registration,
  resolveOpeningVale,
  winningSide,
} from "../src/index.ts";
import { checkInvariants, config, FixedRng, makeState, play, seatsOf } from "./helpers.ts";

const game = pistiGame;

function setup(seatCount: number, partial: Parameters<typeof config>[0] = {}, rng: Rng = new SeededRng(1)) {
  const cfg = config(partial);
  const teams = game.assignTeams?.(cfg, seatCount) ?? [];
  const seats = seatsOf(seatCount).map((s) => ({ ...s, team: teams[s.seat] ?? null }));
  return game.setup({ seats, config: cfg, rng });
}

/** Deck order for FixedRng: 3 face-down, the face-up top, then the stock. */
function orderedDeck(firstFour: CardCode[]): CardCode[] {
  return [...firstFour, ...standardDeck().filter((c) => !firstFour.includes(c))];
}

describe("config and setup", () => {
  test("defaults, accepted values and registration", () => {
    expect(PistiConfigSchema.parse({})).toEqual({ partners: true, targetScore: 101 });
    expect(PistiConfigSchema.parse(undefined)).toEqual({ partners: true, targetScore: 101 });
    expect(PistiConfigSchema.parse({ targetScore: 51 }).targetScore).toBe(51);
    expect(PistiConfigSchema.parse({ targetScore: 151, partners: false })).toEqual({
      partners: false,
      targetScore: 151,
    });
    expect(registration).toHaveLength(1);
    expect(registration[0]?.id).toBe("pisti");
    expect(game.minPlayers).toBe(2);
    expect(game.maxPlayers).toBe(4);
    expect(game.meta).toBeUndefined();
  });

  test("rejects invalid configs", () => {
    for (const bad of [
      { targetScore: 100 },
      { targetScore: "101" },
      { targetScore: 0 },
      { partners: "yes" },
      { extra: 1 },
      { partners: true, targetScore: 101, handSize: 4 },
      null,
      [],
    ]) {
      expect(PistiConfigSchema.safeParse(bad).success).toBe(false);
    }
  });

  test("seat checks reject 3 players", () => {
    expect(game.checkSeats?.(config(), 3)).toBe("Pişti 2 veya 4 kişiyle oynanır.");
    expect(game.checkSeats?.(config(), 2)).toBeNull();
    expect(game.checkSeats?.(config(), 4)).toBeNull();
    expect(game.checkSeats?.(config({ partners: false }), 4)).toBeNull();
  });

  test("teams: opposite partners only for 4 players with partners", () => {
    expect(game.assignTeams?.(config(), 4)).toEqual([0, 1, 0, 1]);
    expect(game.assignTeams?.(config({ partners: false }), 4)).toEqual([null, null, null, null]);
    expect(game.assignTeams?.(config(), 2)).toEqual([null, null]);
  });

  test("setup lays out the table and deals 4 cards each", () => {
    for (const [seatCount, partners, stock, sides] of [
      [2, true, 40, 2],
      [4, true, 32, 2],
      [4, false, 32, 4],
    ] as const) {
      const state = setup(seatCount, { partners });
      checkInvariants(state);
      assertJsonRoundTrip(state);
      expect(state.pile).toHaveLength(4);
      expect(state.faceDown).toBe(3);
      expect(state.stock).toHaveLength(stock);
      expect(state.hands.map((h) => h.length)).toEqual(Array(seatCount).fill(4));
      expect(state.scores).toEqual(Array(sides).fill(0));
      expect(state.partners).toBe(partners && seatCount === 4);
      expect(state.turn).toBe((state.dealer + 1) % seatCount);
      expect(state.pile[3]?.endsWith("11")).toBe(false);
    }
  });

  test("the first dealer is random (rng.int) and the seat after the dealer leads", () => {
    const dealers = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) dealers.add(setup(4, {}, new SeededRng(seed)).dealer);
    expect([...dealers].sort()).toEqual([0, 1, 2, 3]);
    const state = setup(4, {}, new FixedRng(orderedDeck(["S2", "S3", "S4", "S5"]), [2]));
    expect(state.dealer).toBe(2);
    expect(state.turn).toBe(3);
    // Dealing starts at the seat after the dealer: seat 3 receives the first stock card.
    expect(state.hands[3]).toContain(orderedDeck(["S2", "S3", "S4", "S5"])[4] as CardCode);
  });

  test("setup is deterministic for a seed", () => {
    expect(setup(4, {}, new SeededRng(7))).toEqual(setup(4, {}, new SeededRng(7)));
  });
});

describe("opening Vale", () => {
  test("a Vale on top goes back into the stock at a random position and the next card is turned up", () => {
    const order = orderedDeck(["H2", "H3", "H4", "S11"]);
    const stockStart = order.slice(4);
    // ints: dealer 0, then insertion position 5 for the Vale.
    const state = setup(2, {}, new FixedRng(order, [0, 5]));
    expect(state.pile.slice(0, 3)).toEqual(["H2", "H3", "H4"]);
    expect(state.pile[3]).toBe(stockStart[0] as CardCode);
    checkInvariants(state);
    const everywhere = [...state.stock, ...state.hands.flat()];
    expect(everywhere).toContain("S11");
    // The face-down cards are never touched.
    expect(state.faceDown).toBe(3);
  });

  test("repeats until the top card is not a Vale", () => {
    const pile: CardCode[] = ["H2", "H3", "H4", "S11"];
    const stock: CardCode[] = ["D11", "C5", "C6", "C7"];
    // Position 0 re-reveals S11; then S11 goes to position 2 and D11 is turned up; then D11 goes to
    // position 4 (the end) and C5 is turned up.
    resolveOpeningVale(pile, stock, new FixedRng([], [0, 2, 4]));
    expect(pile).toEqual(["H2", "H3", "H4", "C5"]);
    expect(stock).toEqual(["S11", "C6", "C7", "D11"]);
  });

  test("a non-Vale top is left alone", () => {
    const pile: CardCode[] = ["S11", "D11", "H11", "C9"];
    const stock: CardCode[] = ["C11", "H2"];
    resolveOpeningVale(pile, stock, new FixedRng([], []));
    expect(pile).toEqual(["S11", "D11", "H11", "C9"]);
    expect(stock).toEqual(["C11", "H2"]);
  });
});

describe("play and capture", () => {
  const base = (pile: CardCode[], hand: CardCode[], over: Partial<PistiState> = {}) =>
    makeState({ pile, hands: [hand, ["C9", "C8"]], stock: ["D2", "D3"], ...over });

  test("matching rank captures the whole pile", () => {
    const { state } = play(base(["D2", "H5"], ["S5", "C3"]), 0, "S5");
    expect(state.pile).toEqual([]);
    expect(state.captured[0]).toEqual(["D2", "H5", "S5"]);
    expect(state.lastCapture).toEqual({ seat: 0, pisti: 0 });
    expect(state.lastCapturer).toBe(0);
    expect(state.turn).toBe(1);
  });

  test("a non-matching card is added to the pile", () => {
    const { state } = play(base(["H5"], ["S6", "C3"]), 0, "S6");
    expect(state.pile).toEqual(["H5", "S6"]);
    expect(state.captured[0]).toEqual([]);
    expect(state.lastCapture).toBeNull();
  });

  test("a Vale captures any pile", () => {
    const { state } = play(base(["H3", "D9", "C13"], ["S11", "C3"]), 0, "S11");
    expect(state.captured[0]).toEqual(["H3", "D9", "C13", "S11"]);
    expect(state.pistis[0]).toEqual({ normal: 0, vale: 0 });
  });

  test("an empty pile only receives a card (even a Vale)", () => {
    const { state } = play(base([], ["S11", "C3"]), 0, "S11");
    expect(state.pile).toEqual(["S11"]);
    expect(state.captured[0]).toEqual([]);
    expect(state.lastCapture).toBeNull();
  });

  test("pişti: a lone matching card scores 10", () => {
    const { state } = play(base(["H5"], ["S5", "C3"]), 0, "S5");
    expect(state.pistis[0]).toEqual({ normal: 1, vale: 0 });
    expect(state.lastCapture).toEqual({ seat: 0, pisti: 10 });
  });

  test("Vale piştisi: a Vale on a lone Vale scores 20", () => {
    const { state } = play(base(["H11"], ["S11", "C3"]), 0, "S11");
    expect(state.pistis[0]).toEqual({ normal: 0, vale: 1 });
    expect(state.lastCapture).toEqual({ seat: 0, pisti: 20 });
  });

  test("a Vale on a lone non-Vale is a plain capture", () => {
    const { state } = play(base(["H5"], ["S11", "C3"]), 0, "S11");
    expect(state.pistis[0]).toEqual({ normal: 0, vale: 0 });
    expect(state.lastCapture).toEqual({ seat: 0, pisti: 0 });
    expect(state.captured[0]).toEqual(["H5", "S11"]);
  });

  test("the first capture of the opening table is never a pişti and takes the face-down cards", () => {
    const s = base(["C2", "C3", "C4", "H5"], ["S5", "C6"], { faceDown: 3 });
    const { state } = play(s, 0, "S5");
    expect(state.captured[0]).toEqual(["C2", "C3", "C4", "H5", "S5"]);
    expect(state.faceDown).toBe(0);
    expect(state.lastCapture).toEqual({ seat: 0, pisti: 0 });
    const withVale = play(
      {
        ...s,
        hands: [
          ["S11", "C6"],
          ["C9", "C8"],
        ],
      },
      0,
      "S11",
    ).state;
    expect(withVale.captured[0]).toEqual(["C2", "C3", "C4", "H5", "S11"]);
    expect(withVale.pistis[0]).toEqual({ normal: 0, vale: 0 });
  });

  test("a card played on the opening table keeps the face-down cards hidden", () => {
    const s = base(["C2", "C3", "C4", "H5"], ["S6", "C6"], { faceDown: 3 });
    const { state } = play(s, 0, "S6");
    expect(state.faceDown).toBe(3);
    const view = game.projectForPlayer(state, 1);
    expect(view.faceDownCount).toBe(3);
    expect(view.tableTop).toBe("S6");
    expect(view.tableCount).toBe(5);
  });

  test("partners pool captures and pişti counts", () => {
    const s = makeState({
      seatCount: 4,
      partners: true,
      turn: 2,
      pile: ["H5"],
      hands: [["C2"], ["C3"], ["S5", "C4"], ["C6"]],
      stock: ["D2"],
    });
    const { state } = play(s, 2, "S5");
    expect(state.captured).toEqual([["H5", "S5"], []]);
    expect(state.pistis[0]).toEqual({ normal: 1, vale: 0 });
    expect(state.turn).toBe(3);
  });

  test("4 individuals keep separate sides", () => {
    const s = makeState({ seatCount: 4, turn: 2, pile: ["H5"], hands: [["C2"], ["C3"], ["S5", "C4"], ["C6"]] });
    const { state } = play(s, 2, "S5");
    expect(state.captured).toEqual([[], [], ["H5", "S5"], []]);
    expect(state.pistis[2]).toEqual({ normal: 1, vale: 0 });
  });
});

describe("validation", () => {
  const s = makeState({
    pile: ["H5"],
    hands: [
      ["S5", "C3"],
      ["C9", "C8"],
    ],
    stock: ["D2"],
  });

  test("out of turn", () => {
    expect(game.validate(s, 1, { type: "play", card: "C9" })).toEqual({
      ok: false,
      code: "NOT_YOUR_TURN",
      message: "Sıra sizde değil.",
    });
  });

  test("a card not in the hand (including one in another hand) is rejected without revealing anything", () => {
    for (const card of ["C9", "D2", "H5", "S14"] as CardCode[]) {
      const check = game.validate(s, 0, { type: "play", card });
      expect(check).toEqual({ ok: false, code: "ILLEGAL_ACTION", message: "Bu kart elinizde değil." });
    }
  });

  test("no play after the game is over", () => {
    expect(game.validate({ ...s, phase: "complete" }, 0, { type: "play", card: "S5" }).ok).toBe(false);
    expect(game.activeSeats({ ...s, phase: "complete" })).toEqual([]);
    expect(game.activeSeats(s)).toEqual([0]);
  });

  test("action schema is strict", () => {
    expect(PistiActionSchema.safeParse({ type: "play", card: "S5" }).success).toBe(true);
    for (const bad of [
      { type: "play", card: "S15" },
      { type: "play", card: "s5" },
      { type: "play" },
      { type: "play", card: "S5", seat: 1 },
      { type: "pass" },
      { card: "S5" },
      "S5",
    ]) {
      expect(PistiActionSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("dealing and end of hand", () => {
  test("re-deal 4 cards each when every hand is empty and the stock is not (table untouched)", () => {
    const stock = standardDeck().slice(0, 8);
    const s = makeState({ turn: 1, dealer: 1, pile: ["H5", "H7"], hands: [[], ["S9"]], stock });
    const { state, events } = play(s, 1, "S9");
    expect(state.hands.map((h) => h.length)).toEqual([4, 4]);
    expect(state.stock).toEqual([]);
    expect(state.pile).toEqual(["H5", "H7", "S9"]);
    expect(state.turn).toBe(0);
    expect(events.map((e) => e.type)).toContain("cards_dealt");
    // Dealing starts after the dealer (seat 1), so seat 0 gets the first card.
    expect(state.hands[0]?.[0]).toBe(stock[0] as CardCode);
  });

  test("the last capturer takes the remainder (not a pişti) and the dealer rotates", () => {
    const s = makeState({
      turn: 0,
      dealer: 1,
      pile: ["H9", "D4"],
      hands: [["C3"], []],
      captured: [["S14"], ["H14", "D14"]],
      lastCapturer: 1,
    });
    const { state } = play(s, 0, "C3");
    expect(state.lastHand?.handNumber).toBe(1);
    const [a, b] = state.lastHand?.sides ?? [];
    expect(a?.cards).toBe(1);
    expect(b?.cards).toBe(5);
    expect(b?.pisti).toBe(0);
    expect(b?.majority).toBe(3);
    expect(state.scores).toEqual([1, 5]);
    // New hand: dealer rotates from 1 to 0, seat 1 leads, fresh table.
    expect(state.handNumber).toBe(2);
    expect(state.dealer).toBe(0);
    expect(state.turn).toBe(1);
    expect(state.faceDown).toBe(3);
    expect(state.captured).toEqual([[], []]);
    expect(state.pistis).toEqual([
      { normal: 0, vale: 0 },
      { normal: 0, vale: 0 },
    ]);
    checkInvariants(state);
  });

  test("final-play pişti: a pişti with the last card of the hand is not scored", () => {
    const s = makeState({ turn: 1, dealer: 0, pile: ["S5"], hands: [[], ["H5"]], captured: [["C4"], []] });
    const { state, events } = play(s, 1, "H5");
    expect(state.lastCapture).toEqual({ seat: 1, pisti: 0 });
    expect(state.lastHand?.sides[1]?.pisti).toBe(0);
    expect(state.lastHand?.sides[1]?.cards).toBe(2);
    expect(events.find((e) => e.type === "captured")?.payload.voidedPisti).toBe(true);
  });

  test("final-play Vale piştisi is not scored either", () => {
    const s = makeState({ turn: 1, dealer: 0, pile: ["S11"], hands: [[], ["H11"]] });
    const { state } = play(s, 1, "H11");
    expect(state.lastHand?.sides[1]?.valePisti).toBe(0);
    expect(state.lastCapture).toEqual({ seat: 1, pisti: 0 });
  });

  test("a pişti on the last deal but not with the last card scores", () => {
    const s = makeState({ turn: 1, dealer: 0, pile: ["S5"], hands: [["C9"], ["H5"]] });
    const { state } = play(s, 1, "H5");
    expect(state.pistis[1]).toEqual({ normal: 1, vale: 0 });
    expect(state.lastCapture).toEqual({ seat: 1, pisti: 10 });
    const end = play(state, 0, "C9").state;
    expect(end.lastHand?.sides[1]?.pisti).toBe(10);
  });
});

describe("hand scoring", () => {
  test("aces, Vales, ♣2, ♦10, majority and pişti points", () => {
    const sides = handBreakdown(
      [
        ["S14", "H14", "S11", "C2", "D10", "H3", "H4", "H6"],
        ["C14", "D11", "H11", "C10", "S10"],
      ],
      [
        { normal: 2, vale: 0 },
        { normal: 0, vale: 1 },
      ],
    );
    expect(sides[0]).toEqual({
      cards: 8,
      cardPoints: 8,
      aces: 2,
      vales: 1,
      clubTwo: 2,
      diamondTen: 3,
      majority: 3,
      pisti: 20,
      valePisti: 0,
      total: 31,
    });
    expect(sides[1]).toEqual({
      cards: 5,
      cardPoints: 3,
      aces: 1,
      vales: 2,
      clubTwo: 0,
      diamondTen: 0,
      majority: 0,
      pisti: 0,
      valePisti: 20,
      total: 23,
    });
  });

  test("a card-count tie awards no majority", () => {
    const zero = { normal: 0, vale: 0 };
    const sides = handBreakdown([["H2", "H3"], ["H4", "H5"], ["H6"], []], [zero, zero, zero, zero]);
    expect(sides.map((s) => s.majority)).toEqual([0, 0, 0, 0]);
    const unique = handBreakdown([["H2", "H3"], ["H4"], ["H6"], []], [zero, zero, zero, zero]);
    expect(unique.map((s) => s.majority)).toEqual([3, 0, 0, 0]);
  });

  test("all fixed card points add up to 13 per deck", () => {
    const [all] = handBreakdown([standardDeck()], [{ normal: 0, vale: 0 }]);
    expect((all?.aces ?? 0) + (all?.vales ?? 0) + (all?.clubTwo ?? 0) + (all?.diamondTen ?? 0)).toBe(13);
    expect(all?.cardPoints).toBe(13);
  });
});

describe("game end and outcome", () => {
  const finalPlay = (over: Partial<PistiState>) =>
    makeState({ turn: 0, dealer: 1, pile: [], hands: [["C5"], []], lastCapturer: 1, ...over });

  test("the default target is 101; reaching it with a unique lead ends the game", () => {
    const s = finalPlay({ scores: [100, 40], captured: [["S14", "D3", "D4"], ["H6"]] });
    const { state, events } = play(s, 0, "C5");
    // Side 0: ace 1 + majority? side 0 has 3 cards, side 1 has 2 (H6 + C5 remainder) -> 1 + 3.
    expect(state.scores).toEqual([104, 40]);
    expect(state.phase).toBe("complete");
    expect(events.map((e) => e.type)).toContain("game_completed");
    expect(game.activeSeats(state)).toEqual([]);
    expect(game.projectForSpectator(state).turn).toBeNull();
    expect(game.outcome(state)).toEqual({ winnerSeats: [0], scores: { 0: 104, 1: 40 } });
  });

  test("below the target the game continues", () => {
    const s = finalPlay({ scores: [90, 40], captured: [["S14"], []] });
    const { state } = play(s, 0, "C5");
    expect(state.phase).toBe("playing");
    expect(game.outcome(state)).toBeNull();
  });

  test("a tie at or above the target plays another hand", () => {
    // Side 0: S14 + D3 = 2 cards, 1 point. Side 1: H14 + remainder C5 = 2 cards, 1 point. No majority.
    const s = finalPlay({ scores: [100, 100], captured: [["S14", "D3"], ["H14"]] });
    const { state } = play(s, 0, "C5");
    expect(state.scores).toEqual([101, 101]);
    expect(state.phase).toBe("playing");
    expect(state.handNumber).toBe(2);
    expect(state.dealer).toBe(0);
    expect(game.outcome(state)).toBeNull();
  });

  test("targets 51 and 151", () => {
    expect(winningSide([51, 50], 51)).toBe(0);
    expect(winningSide([50, 49], 51)).toBeNull();
    expect(winningSide([120, 30], 151)).toBeNull();
    expect(winningSide([151, 152], 151)).toBe(1);
    expect(winningSide([160, 160, 3, 4], 151)).toBeNull();
    const s = finalPlay({ targetScore: 151, scores: [140, 40], captured: [["S14", "D3", "D4"], []] });
    expect(play(s, 0, "C5").state.phase).toBe("playing");
    const s51 = finalPlay({ targetScore: 51, scores: [50, 40], captured: [["S14", "D3", "D4"], []] });
    expect(play(s51, 0, "C5").state.phase).toBe("complete");
  });

  test("partner outcome lists both partners and team scores", () => {
    const s = makeState({
      seatCount: 4,
      partners: true,
      turn: 1,
      dealer: 0,
      hands: [[], ["C5"], [], []],
      lastCapturer: 3,
      scores: [60, 99],
      captured: [["S14"], ["H14", "D14"]],
    });
    const { state } = play(s, 1, "C5");
    expect(state.phase).toBe("complete");
    expect(game.outcome(state)).toEqual({
      winnerSeats: [1, 3],
      scores: { 0: 61, 1: 104, 2: 61, 3: 104 },
      teamScores: { 0: 61, 1: 104 },
    });
  });

  test("4 individuals: single winner, no team scores", () => {
    const s = makeState({
      seatCount: 4,
      turn: 1,
      dealer: 0,
      hands: [[], ["C5"], [], []],
      lastCapturer: 2,
      targetScore: 51,
      scores: [10, 20, 50, 5],
      captured: [[], [], ["S14", "H14"], []],
    });
    const { state } = play(s, 1, "C5");
    expect(game.outcome(state)).toEqual({ winnerSeats: [2], scores: { 0: 10, 1: 20, 2: 55, 3: 5 } });
  });
});

// ---------------------------------------------------------------------------
// Projections
// ---------------------------------------------------------------------------

const FORBIDDEN_KEYS = ["stock", "hands", "pile", "captured", "faceDown", "lastCapturer"];

/** Cards a viewer must never see: stock, other hands, face-down table cards, captured piles. */
function hiddenFrom(state: PistiState, seat: number | null): CardCode[] {
  return [
    ...state.stock,
    ...state.hands.flatMap((h, s) => (s === seat ? [] : h)),
    ...state.pile.slice(0, state.faceDown),
    ...state.captured.flat(),
  ];
}

function assertProjectionsPrivate(state: PistiState): void {
  for (let seat = 0; seat < state.seatCount; seat++) {
    const view = game.projectForPlayer(state, seat);
    assertJsonRoundTrip(view);
    for (const key of FORBIDDEN_KEYS) if (findKeyPaths(view, key).length) throw new Error(`leaked key ${key}`);
    const leaves = new Set(collectLeaves(view));
    for (const card of hiddenFrom(state, seat)) if (leaves.has(card)) throw new Error(`seat ${seat} sees ${card}`);
    if (JSON.stringify([...view.hand].sort()) !== JSON.stringify([...(state.hands[seat] ?? [])].sort()))
      throw new Error("own hand mismatch");
  }
  const spectator = game.projectForSpectator(state);
  for (const key of FORBIDDEN_KEYS)
    if (findKeyPaths(spectator, key).length) throw new Error(`spectator leaked key ${key}`);
  if ("hand" in spectator || "seat" in spectator) throw new Error("spectator view has a seat or hand");
  const leaves = new Set(collectLeaves(spectator));
  for (const card of hiddenFrom(state, null)) if (leaves.has(card)) throw new Error(`spectator sees ${card}`);
}

/** Redistributes everything `seat` cannot see, keeping every count. */
function permuteHidden(state: PistiState, seat: number | null, rng: SeededRng): PistiState {
  const copy = structuredClone(state);
  const pool = rng.shuffle(hiddenFrom(state, seat));
  const take = (n: number) => pool.splice(0, n);
  copy.stock = take(copy.stock.length);
  copy.hands = copy.hands.map((h, s) => (s === seat ? h : take(h.length)));
  copy.pile = [...take(copy.faceDown), ...copy.pile.slice(copy.faceDown)];
  copy.captured = copy.captured.map((c) => take(c.length));
  return copy;
}

describe("projections", () => {
  test("player view = public view + own sorted hand; spectator has no hand", () => {
    const state = setup(4, { partners: false }, new SeededRng(3));
    const view = game.projectForPlayer(state, 1);
    expect(view.seat).toBe(1);
    expect(view.hand).toHaveLength(4);
    const { seat: _s, hand: _h, ...rest } = view;
    expect(rest).toEqual(game.projectForSpectator(state));
    expect(view.faceDownCount).toBe(3);
    expect(view.tableCount).toBe(4);
    expect(view.tableTop).toBe(state.pile[3] as CardCode);
    expect(view.stockCount).toBe(32);
    expect(view.lastHand).toBeNull();
    expect(view.dealer).toBe(state.dealer);
    assertProjectionsPrivate(state);
  });

  test("the hand-end breakdown publishes only card-point subtotals, never per-card fields", () => {
    const s = makeState({
      turn: 0,
      dealer: 1,
      hands: [["C5"], []],
      lastCapturer: 0,
      captured: [["C2", "D10", "S14"], ["S11"]],
    });
    const { state, events } = play(s, 0, "C5");
    const view = game.projectForSpectator(state);
    expect(view.lastHand?.sides[0]).toEqual({ cards: 4, cardPoints: 6, majority: 3, pisti: 0, valePisti: 0, total: 9 });
    for (const key of ["aces", "vales", "clubTwo", "diamondTen"]) {
      expect(findKeyPaths(view, key)).toEqual([]);
      expect(findKeyPaths(game.projectForPlayer(state, 0), key)).toEqual([]);
    }
    // The per-card detail stays in the server-side event.
    expect(findKeyPaths(events.find((e) => e.type === "hand_scored")?.payload, "clubTwo").length).toBe(2);
  });

  test("a stored breakdown with per-card fields (older format) is projected without them", () => {
    const legacy = {
      cards: 4,
      aces: 1,
      vales: 0,
      clubTwo: 2,
      diamondTen: 3,
      majority: 3,
      pisti: 10,
      valePisti: 0,
      total: 19,
    } as unknown as PistiHandBreakdown;
    const s = makeState({ hands: [["C5"], ["C6"]], lastHand: { handNumber: 1, sides: [legacy, legacy] } });
    const view = game.projectForSpectator(s);
    expect(view.lastHand?.sides[0]).toEqual({
      cards: 4,
      cardPoints: 6,
      majority: 3,
      pisti: 10,
      valePisti: 0,
      total: 19,
    });
    for (const key of ["aces", "vales", "clubTwo", "diamondTen"]) expect(findKeyPaths(view, key)).toEqual([]);
  });

  test("the face-down cards stay hidden before and after they are captured", () => {
    const s = makeState({
      pile: ["C2", "C3", "C4", "H5"],
      faceDown: 3,
      hands: [
        ["S5", "D9"],
        ["H9", "D8"],
      ],
      stock: ["D2"],
    });
    assertProjectionsPrivate(s);
    const { state } = play(s, 0, "S5");
    const view = game.projectForPlayer(state, 0);
    expect(view.faceDownCount).toBe(0);
    expect(view.capturedCounts).toEqual([5, 0]);
    expect(view.tableTop).toBeNull();
    const leaves = new Set(collectLeaves(view));
    for (const c of ["C2", "C3", "C4"]) expect(leaves.has(c)).toBe(false);
    assertProjectionsPrivate(state);
  });

  test("non-interference: permuting hidden cards leaves other views byte-identical", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const seatCount = seed % 2 === 0 ? 4 : 2;
      let state = setup(seatCount, { partners: seed % 4 === 0 }, new SeededRng(seed));
      const rng = new SeededRng(seed * 31);
      // advance a few random legal plays so captures and partial piles exist
      for (let i = 0; i < seed % 17; i++) {
        const hand = state.hands[state.turn] as CardCode[];
        state = play(state, state.turn, hand[rng.int(hand.length)] as CardCode, rng).state;
      }
      for (let seat = 0; seat < seatCount; seat++) {
        const before = JSON.stringify(game.projectForPlayer(state, seat));
        const permuted = permuteHidden(state, seat, rng);
        checkInvariants(permuted);
        expect(JSON.stringify(game.projectForPlayer(permuted, seat))).toBe(before);
      }
      const spectatorBefore = JSON.stringify(game.projectForSpectator(state));
      expect(JSON.stringify(game.projectForSpectator(permuteHidden(state, null, rng)))).toBe(spectatorBefore);
    }
  });
});

// ---------------------------------------------------------------------------
// Bounded, reproducible playouts
// ---------------------------------------------------------------------------

/**
 * Why games end: every hand plays all 52 cards in 48 plays and hands out the 13 fixed card points, so the
 * total score grows by at least 13 per hand and some side reaches any target (at most 151) within a bounded
 * number of hands. The only way to continue past that is an exact tie at the top, which the tie rule plays
 * on; repeated exact ties at the top of the cumulative scores are possible in principle (so termination holds
 * with probability 1, not by a hard bound). The cap is therefore a test budget: the fixed seeds below are
 * deterministic, and exceeding the cap on any of them fails the test.
 */
const MAX_HANDS = 120;
const STEP_CAP = MAX_HANDS * 48;

describe("seeded playouts", () => {
  const variants = [
    { seatCount: 2, partners: true },
    { seatCount: 4, partners: true },
    { seatCount: 4, partners: false },
  ] as const;
  const targets = [51, 101, 151] as const;

  test("240 seeds of uniform random legal play finish under the cap with invariants intact", () => {
    const seen = { complete: 0, pisti: 0, valePisti: 0 };
    for (let seed = 1; seed <= 240; seed++) {
      const variant = variants[seed % 3] as (typeof variants)[number];
      const targetScore = targets[Math.floor(seed / 3) % 3] as (typeof targets)[number];
      const rng = new SeededRng(seed);
      let state = setup(variant.seatCount, { partners: variant.partners, targetScore }, rng);
      let steps = 0;
      let prevScores = [...state.scores];
      while (game.outcome(state) === null) {
        if (++steps > STEP_CAP) throw new Error(`seed ${seed}: exceeded ${STEP_CAP} steps`);
        const seat = state.turn;
        expect(game.activeSeats(state)).toEqual([seat]);
        const hand = state.hands[seat] as CardCode[];
        const card = hand[rng.int(hand.length)] as CardCode;
        const result = play(state, seat, card, rng);
        state = assertJsonRoundTrip(result.state);
        checkInvariants(state);
        if (state.scores.some((s, i) => s < (prevScores[i] ?? 0))) throw new Error(`seed ${seed}: score decreased`);
        prevScores = [...state.scores];
        if (state.lastCapture?.pisti === 10) seen.pisti++;
        if (state.lastCapture?.pisti === 20) seen.valePisti++;
        if (seed <= 30) assertProjectionsPrivate(state);
      }
      const outcome = game.outcome(state);
      expect(outcome?.winnerSeats.length).toBeGreaterThan(0);
      const best = Math.max(...state.scores);
      expect(best).toBeGreaterThanOrEqual(targetScore);
      expect(state.scores.filter((s) => s === best)).toHaveLength(1);
      if (variant.partners && variant.seatCount === 4) expect(outcome?.teamScores).toBeDefined();
      else expect(outcome?.teamScores).toBeUndefined();
      seen.complete++;
    }
    expect(seen.complete).toBe(240);
    expect(seen.pisti).toBeGreaterThan(0);
    expect(seen.valePisti).toBeGreaterThan(0);
  }, 60_000);
});
