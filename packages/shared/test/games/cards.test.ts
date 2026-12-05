import { describe, expect, test } from "bun:test";
import {
  type CardCode,
  cardCode,
  cardLabel,
  compareForHand,
  isCardCode,
  isRedSuit,
  parseCard,
  RANK_LABEL,
  RANKS,
  SUIT_LABEL,
  SUITS,
  standardDeck,
} from "../../src/games/cards.ts";

describe("cards", () => {
  test("standard deck has 52 unique valid cards", () => {
    const deck = standardDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck).size).toBe(52);
    for (const card of deck) expect(isCardCode(card)).toBe(true);
    for (const suit of SUITS) expect(deck.filter((c) => parseCard(c).suit === suit)).toHaveLength(13);
  });

  test("parse/format round trip for every card", () => {
    for (const code of standardDeck()) expect(cardCode(parseCard(code))).toBe(code);
    for (const suit of SUITS)
      for (const rank of RANKS) expect(parseCard(cardCode({ suit, rank }))).toEqual({ suit, rank });
  });

  test("rejects malformed codes", () => {
    for (const bad of [
      "",
      "S1",
      "S15",
      "S0",
      "X10",
      "s10",
      "S010",
      "S 10",
      "10S",
      "H",
      "D11x",
      14,
      null,
      undefined,
      {},
    ]) {
      expect(isCardCode(bad)).toBe(false);
    }
    expect(() => parseCard("S15")).toThrow();
    expect(() => parseCard("Z2")).toThrow();
  });

  test("Turkish labels", () => {
    expect(cardLabel("S14")).toBe("Maça As");
    expect(cardLabel("H11")).toBe("Kupa Vale");
    expect(cardLabel("D10")).toBe("Karo 10");
    expect(cardLabel("C12")).toBe("Sinek Kız");
    expect(cardLabel("C13")).toBe("Sinek Papaz");
    expect(SUIT_LABEL).toEqual({ S: "Maça", H: "Kupa", D: "Karo", C: "Sinek" });
    expect(RANK_LABEL[2]).toBe("2");
    expect(isRedSuit("H")).toBe(true);
    expect(isRedSuit("D")).toBe(true);
    expect(isRedSuit("S")).toBe(false);
    expect(isRedSuit("C")).toBe(false);
  });

  test("compareForHand sorts by suit then rank", () => {
    const hand: CardCode[] = ["C2", "S14", "H10", "S2", "D11", "H3"];
    expect([...hand].sort(compareForHand)).toEqual(["S2", "S14", "H3", "H10", "D11", "C2"]);
    expect([...standardDeck()].reverse().sort(compareForHand)).toEqual(standardDeck());
  });
});
