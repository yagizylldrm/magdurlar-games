import { type BatakView, mustBid, nextMinBid } from "@magdurlar/shared/games/batak";
import { SUIT_LABEL, SUIT_SYMBOL, type Suit } from "@magdurlar/shared/games/cards";
import type { StatusLine } from "../common/status.ts";

/** An auction or trump choice that has not been sent yet. */
export type BatakChoice = { type: "bid"; amount: number } | { type: "pass" } | { type: "trump"; suit: Suit };

export function choiceLabel(choice: BatakChoice): string {
  if (choice.type === "bid") return `${choice.amount} ihale`;
  if (choice.type === "pass") return "Pas";
  return `Koz ${SUIT_SYMBOL[choice.suit]} ${SUIT_LABEL[choice.suit]}`;
}

/** The choice if it can still be sent for this projection, else null. The server validates again. */
export function validChoice(choice: BatakChoice | null, view: BatakView, myTurn: boolean): BatakChoice | null {
  if (!choice || !myTurn) return null;
  if (choice.type === "trump") return view.phase === "trump" ? choice : null;
  if (view.phase !== "bidding") return null;
  if (choice.type === "pass") return mustBid(view) ? null : choice;
  return choice.amount >= nextMinBid(view) && choice.amount <= 13 ? choice : null;
}

export function batakStatus(
  view: BatakView,
  me: number | null,
  nameOf: (seat: number) => string,
  local: {
    choice: BatakChoice | null;
    /** Name of a card selected but not yet played (phones). */
    card: string | null;
    /** Winner of the trick the latest live step completed. */
    trickWinner: number | null;
  },
): StatusLine {
  if (view.phase === "complete") return { kind: "finished", text: "Oyun bitti" };
  const mine = me !== null && view.turn === me;
  const who = view.turn === null ? "" : nameOf(view.turn);
  if (view.phase === "handOver") return { kind: "opponent", text: "El bitti — yeni el hazırlanıyor" };
  if (local.choice) {
    return { kind: "confirm", text: `${choiceLabel(local.choice)} seçildi — Onayla ya da değiştir` };
  }
  if (view.phase === "bidding") {
    if (!mine) return { kind: "opponent", text: `${who} ihale düşünüyor` };
    return mustBid(view)
      ? { kind: "mine", text: "Sıra sende — İhale vermek zorunlu", detail: "Herkes pas geçti." }
      : { kind: "mine", text: "Sıra sende — İhale ver veya pas geç", detail: `En az ${nextMinBid(view)}.` };
  }
  if (view.phase === "trump") {
    const contract = view.contract;
    return mine
      ? { kind: "mine", text: `İhaleyi aldın (${contract?.bid ?? ""}) — Koz seç` }
      : { kind: "opponent", text: `${contract ? nameOf(contract.seat) : who} kozu seçiyor` };
  }
  const won = local.trickWinner === null ? null : `El tamamlandı — ${nameOf(local.trickWinner)} aldı`;
  if (!mine)
    return { kind: "opponent", text: won ?? `${who} kart oynuyor`, detail: won ? `${who} kart oynuyor.` : null };
  if (local.card) return { kind: "confirm", text: `${local.card} seçildi — Oyna ya da Vazgeç`, detail: won };
  const restricted = "legalCards" in view && view.legalCards.length < view.hand.length;
  const instruction = view.trick.length === 0 ? "Sıra sende — Eli sen aç" : "Sıra sende — Kart oyna";
  return {
    kind: "mine",
    text: instruction,
    detail: [won, restricted ? "Soluk kartlar şimdi oynanamaz." : null].filter(Boolean).join(" · ") || null,
  };
}
