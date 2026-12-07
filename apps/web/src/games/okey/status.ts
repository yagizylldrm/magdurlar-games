import { OPEN_MIN_PAIRS, OPEN_THRESHOLD } from "@magdurlar/shared/games/okey";
import type { StatusLine } from "../common/status.ts";

export interface OkeyStatusInput {
  is101: boolean;
  phase: "draw" | "discard" | "complete";
  mine: boolean;
  /** Name of the player to act. */
  who: string;
  canTake: boolean;
  opened: boolean;
  selected: number;
  /** Value of the pending series and sets, or null when the groups are not all of those. */
  openTotal: number | null;
  /** Number of pending groups when all are pairs, else 0. */
  pairs: number;
}

/** Instruction for the current step. The detail says why discard, finish or opening is not available yet. */
export function okeyStatus(s: OkeyStatusInput): StatusLine {
  if (s.phase === "complete") return { kind: "finished", text: "Oyun bitti" };
  if (!s.mine) {
    return {
      kind: "opponent",
      text: `${s.who} ${s.phase === "draw" ? "taş çekiyor" : "taş atıyor"}`,
      detail: "Beklerken ıstakanı dizebilirsin.",
    };
  }
  if (s.phase === "draw") {
    const text = !s.canTake
      ? "Sıra sende — Desteden taş çek"
      : !s.is101
        ? "Sıra sende — Desteden çek ya da yandaki taşı al"
        : s.opened
          ? "Sıra sende — Taş çek veya yandaki taşı işle"
          : "Sıra sende — Taş çek veya yandaki taşla aç";
    return { kind: "mine", text };
  }
  const pick = s.selected === 1 ? null : "Atmak veya bitirmek için tek bir taş seç.";
  if (!s.is101) return { kind: "mine", text: "Sıra sende — Bir taş at ya da bitir", detail: pick };
  if (s.opened) return { kind: "mine", text: "Sıra sende — Taş işle, per indir ya da taş at", detail: pick };
  if (s.openTotal !== null && s.openTotal >= OPEN_THRESHOLD) {
    return { kind: "mine", text: `Açabilirsin: ${s.openTotal} puan`, detail: pick };
  }
  if (s.pairs >= OPEN_MIN_PAIRS) return { kind: "mine", text: `Açabilirsin: ${s.pairs} çift`, detail: pick };
  return {
    kind: "mine",
    text: "Sıra sende — Taşları grupla, sonra bir taş at",
    detail:
      s.pairs > 0
        ? `Açmak için ${OPEN_MIN_PAIRS - s.pairs} çift daha gerek.`
        : `Açmak için ${OPEN_THRESHOLD - (s.openTotal ?? 0)} puan daha gerek.`,
  };
}
