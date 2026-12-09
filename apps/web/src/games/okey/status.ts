import { OPEN_MIN_PAIRS, OPEN_THRESHOLD } from "@magdurlar/shared/games/okey";
import { msg } from "@/i18n/index.ts";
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
  const t = msg().okey.status;
  if (s.phase === "complete") return { kind: "finished", text: t.over };
  if (!s.mine) {
    return {
      kind: "opponent",
      text: s.phase === "draw" ? t.drawing(s.who) : t.discarding(s.who),
      detail: t.arrangeWhileWaiting,
    };
  }
  if (s.phase === "draw") {
    const text = !s.canTake ? t.drawFromStock : !s.is101 ? t.drawOrTake : s.opened ? t.drawOrLayoff : t.drawOrOpen;
    return { kind: "mine", text };
  }
  const pick = s.selected === 1 ? null : t.pickOne;
  if (!s.is101) return { kind: "mine", text: t.discardOrFinish, detail: pick };
  if (s.opened) return { kind: "mine", text: t.layoffOrDiscard, detail: pick };
  if (s.openTotal !== null && s.openTotal >= OPEN_THRESHOLD) {
    return { kind: "mine", text: t.canOpenTotal(s.openTotal), detail: pick };
  }
  if (s.pairs >= OPEN_MIN_PAIRS) return { kind: "mine", text: t.canOpenPairs(s.pairs), detail: pick };
  return {
    kind: "mine",
    text: t.groupThenDiscard,
    detail: s.pairs > 0 ? t.morePairs(OPEN_MIN_PAIRS - s.pairs) : t.morePoints(OPEN_THRESHOLD - (s.openTotal ?? 0)),
  };
}
