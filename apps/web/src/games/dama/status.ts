import type { DamaSpectatorView } from "@magdurlar/shared/games/dama";
import { msg } from "@/i18n/index.ts";
import type { StatusLine } from "../common/status.ts";

export function damaStatus(
  view: DamaSpectatorView,
  me: number | null,
  nameOf: (seat: number) => string,
  local: { preview: string | null; steps: number; confirmDraw: boolean; captured?: boolean },
): StatusLine {
  const t = msg().dama.status;
  if (view.result) return { kind: "finished", text: t.over };
  if (local.confirmDraw) return { kind: "confirm", text: t.confirmDraw };
  if (me !== null && view.drawOffer !== null && view.drawOffer !== me) {
    return { kind: "mine", text: t.answerDraw, detail: t.offeredBy(nameOf(view.drawOffer)) };
  }
  const taken = view.lastMove?.captured.length ?? 0;
  const lastTaken = local.captured && taken > 0 ? t.took(nameOf(1 - view.turn), taken) : null;
  if (me !== view.turn) {
    return {
      kind: "opponent",
      text: view.drawOffer === me && me !== null ? t.drawWaiting : t.opponentMove,
      detail: lastTaken,
    };
  }
  if (local.preview) return { kind: "confirm", text: t.ready(local.preview) };
  const must = view.legalMoves[0]?.captures ?? 0;
  if (local.steps > 1) {
    return { kind: "mine", text: t.continueCapture, detail: t.progress(local.steps - 1, must) };
  }
  if (must > 0) {
    return {
      kind: "mine",
      text: t.mustCapture,
      detail: t.mustMost(must),
    };
  }
  return { kind: "mine", text: t.mine, detail: lastTaken };
}
