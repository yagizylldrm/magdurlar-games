/**
 * Standard 52-card French deck shared by the card games (Pişti, Batak). Browser-safe: types, labels and
 * pure helpers only. A card code is the suit letter followed by the rank number, e.g. "S14" (Maça As).
 */

/** Maça (spades), Kupa (hearts), Karo (diamonds), Sinek (clubs). */
export type Suit = "S" | "H" | "D" | "C";
/** 2..10 are pip cards; 11 Vale (Bacak), 12 Kız, 13 Papaz, 14 As. */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
export type CardCode = `${Suit}${Rank}`;

export interface Card {
  suit: Suit;
  rank: Rank;
}

export const SUITS: readonly Suit[] = ["S", "H", "D", "C"];
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export const JACK: Rank = 11;
export const ACE: Rank = 14;

export const SUIT_LABEL: Readonly<Record<Suit, string>> = { S: "Maça", H: "Kupa", D: "Karo", C: "Sinek" };
export const SUIT_SYMBOL: Readonly<Record<Suit, string>> = { S: "♠", H: "♥", D: "♦", C: "♣" };

export const RANK_LABEL: Readonly<Record<Rank, string>> = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "Vale",
  12: "Kız",
  13: "Papaz",
  14: "As",
};

/** Short face text for a card corner (e.g. "V", "K", "P", "A"). */
export const RANK_SHORT: Readonly<Record<Rank, string>> = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "V",
  12: "K",
  13: "P",
  14: "A",
};

const CARD_PATTERN = /^([SHDC])(1[0-4]|[2-9])$/;

export function isCardCode(value: unknown): value is CardCode {
  return typeof value === "string" && CARD_PATTERN.test(value);
}

export function cardCode(card: Card): CardCode {
  return `${card.suit}${card.rank}`;
}

/** Parses a card code; throws on anything that is not a valid code. */
export function parseCard(code: string): Card {
  const match = CARD_PATTERN.exec(code);
  if (!match) throw new Error(`invalid card code: ${code}`);
  return { suit: match[1] as Suit, rank: Number(match[2]) as Rank };
}

export function rankOf(code: CardCode): Rank {
  return parseCard(code).rank;
}

export function suitOf(code: CardCode): Suit {
  return parseCard(code).suit;
}

/** All 52 cards in a fixed order (suit order S, H, D, C; ranks ascending). */
export function standardDeck(): CardCode[] {
  return SUITS.flatMap((suit) => RANKS.map((rank) => cardCode({ suit, rank })));
}

/** Turkish name, e.g. "Maça As", "Karo 10". */
export function cardLabel(code: CardCode): string {
  const { suit, rank } = parseCard(code);
  return `${SUIT_LABEL[suit]} ${RANK_LABEL[rank]}`;
}

export function isRedSuit(suit: Suit): boolean {
  return suit === "H" || suit === "D";
}

/** Sort order for a hand: by suit (S, H, D, C), then by rank ascending. */
export function compareForHand(a: CardCode, b: CardCode): number {
  const ca = parseCard(a);
  const cb = parseCard(b);
  const bySuit = SUITS.indexOf(ca.suit) - SUITS.indexOf(cb.suit);
  return bySuit !== 0 ? bySuit : ca.rank - cb.rank;
}
