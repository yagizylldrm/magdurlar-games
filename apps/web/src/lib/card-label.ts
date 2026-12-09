import { type CardCode, parseCard } from "@magdurlar/shared/games/cards";
import { msg } from "@/i18n/index.ts";

/** Spoken name of a card in the current language, e.g. "Spades Ace" / "Maça As". Pip cards show their number. */
export function cardName(code: CardCode): string {
  const { suit, rank } = parseCard(code);
  const m = msg().cards;
  const rankName = rank >= 11 ? m.ranks[rank as 11 | 12 | 13 | 14] : String(rank);
  return `${m.suits[suit]} ${rankName}`;
}
