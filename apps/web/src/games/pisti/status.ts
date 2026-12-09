import type { PistiView } from "@magdurlar/shared/games/pisti";
import { msg } from "@/i18n/index.ts";
import type { StatusLine } from "../common/status.ts";

/** What the most recent play captured, if anything. Public information only. */
export function captureText(capture: PistiView["lastCapture"], nameOf: (seat: number) => string): string | null {
  if (!capture) return null;
  const t = msg().cards.pisti.capture;
  if (capture.pisti === 20) return t.vale(nameOf(capture.seat));
  if (capture.pisti === 10) return t.pisti(nameOf(capture.seat));
  return t.took(nameOf(capture.seat));
}

export function pistiStatus(
  view: PistiView,
  me: number | null,
  nameOf: (seat: number) => string,
  /** `captured`: the latest live step captured the pile. */
  local: { card: string | null; dealt: boolean; captured?: boolean },
): StatusLine {
  const t = msg().cards.pisti.status;
  if (view.phase === "complete" || view.turn === null) return { kind: "finished", text: t.over };
  // Only the live step that captured reports it, so a reload or reconnect replays nothing.
  const detail = local.captured ? captureText(view.lastCapture, nameOf) : null;
  const prefix = local.dealt ? t.dealt : "";
  if (me !== view.turn) return { kind: "opponent", text: t.opponent(prefix, nameOf(view.turn)), detail };
  if (local.card) return { kind: "confirm", text: t.selected(local.card), detail };
  return {
    kind: "mine",
    text: t.mine(prefix),
    detail: detail ?? (view.tableTop ? null : t.emptyTable),
  };
}
