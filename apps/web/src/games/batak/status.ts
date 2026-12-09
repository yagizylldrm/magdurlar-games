import { type BatakView, mustBid, nextMinBid } from "@magdurlar/shared/games/batak";
import { SUIT_SYMBOL, type Suit } from "@magdurlar/shared/games/cards";
import { msg } from "@/i18n/index.ts";
import type { StatusLine } from "../common/status.ts";

/** An auction or trump choice that has not been sent yet. */
export type BatakChoice = { type: "bid"; amount: number } | { type: "pass" } | { type: "trump"; suit: Suit };

export function choiceLabel(choice: BatakChoice): string {
  const t = msg().batak.choice;
  if (choice.type === "bid") return t.bid(choice.amount);
  if (choice.type === "pass") return t.pass;
  return t.trump(`${SUIT_SYMBOL[choice.suit]} ${msg().cards.suits[choice.suit]}`);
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
  const t = msg().batak.status;
  if (view.phase === "complete") return { kind: "finished", text: t.over };
  const mine = me !== null && view.turn === me;
  const who = view.turn === null ? "" : nameOf(view.turn);
  if (view.phase === "handOver") return { kind: "opponent", text: t.handOver };
  if (local.choice) {
    return { kind: "confirm", text: t.chosen(choiceLabel(local.choice)) };
  }
  if (view.phase === "bidding") {
    if (!mine) return { kind: "opponent", text: t.thinking(who) };
    return mustBid(view)
      ? { kind: "mine", text: t.mustBid, detail: t.allPassed }
      : { kind: "mine", text: t.bidOrPass, detail: t.atLeast(nextMinBid(view)) };
  }
  if (view.phase === "trump") {
    const contract = view.contract;
    return mine
      ? { kind: "mine", text: t.won(contract?.bid ?? "") }
      : { kind: "opponent", text: t.choosingTrump(contract ? nameOf(contract.seat) : who) };
  }
  const won = local.trickWinner === null ? null : t.trickDone(nameOf(local.trickWinner));
  if (!mine) return { kind: "opponent", text: won ?? t.playing(who), detail: won ? t.playingSentence(who) : null };
  if (local.card) return { kind: "confirm", text: t.cardSelected(local.card), detail: won };
  const restricted = "legalCards" in view && view.legalCards.length < view.hand.length;
  const instruction = view.trick.length === 0 ? t.lead : t.play;
  return {
    kind: "mine",
    text: instruction,
    detail: [won, restricted ? t.restricted : null].filter(Boolean).join(" · ") || null,
  };
}
