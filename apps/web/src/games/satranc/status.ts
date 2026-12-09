import { type SatrancPublicView, seatOfColor } from "@magdurlar/shared/games/satranc";
import { msg } from "@/i18n/index.ts";
import type { StatusLine } from "../common/status.ts";

/** What the player should do now, from the projection and this browser's unsent choice. */
export function satrancStatus(
  view: SatrancPublicView,
  me: number | null,
  nameOf: (seat: number) => string,
  local: { preview: string | null; selected: string | null; captured?: boolean },
): StatusLine {
  const t = msg().chess.status;
  if (view.result) return { kind: "finished", text: t.over };
  const active = seatOfColor(view.white, view.turn);
  if (me !== null && view.drawOffer !== null && view.drawOffer !== me) {
    return { kind: "mine", text: t.answerDraw, detail: t.offeredBy(nameOf(view.drawOffer)) };
  }
  if (me !== active) {
    return {
      kind: "opponent",
      text: view.drawOffer === me && me !== null ? t.drawWaiting : t.opponentMove,
      detail: view.check ? t.inCheck(nameOf(active)) : null,
    };
  }
  if (local.preview) {
    return { kind: "confirm", text: t.ready(local.preview) };
  }
  const took = local.captured ? t.tookPiece : null;
  if (view.check) {
    return { kind: "mine", text: t.youInCheck, detail: t.onlyEscapes };
  }
  if (local.selected) return { kind: "mine", text: t.selected(local.selected) };
  return { kind: "mine", text: t.mine, detail: took };
}
