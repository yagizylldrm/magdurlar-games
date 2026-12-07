import type { PistiView } from "@magdurlar/shared/games/pisti";
import type { StatusLine } from "../common/status.ts";

/** What the most recent play captured, if anything. Public information only. */
export function captureText(capture: PistiView["lastCapture"], nameOf: (seat: number) => string): string | null {
  if (!capture) return null;
  if (capture.pisti === 20) return `Vale piştisi! ${nameOf(capture.seat)} +20`;
  if (capture.pisti === 10) return `Pişti! ${nameOf(capture.seat)} +10`;
  return `${nameOf(capture.seat)} yerdeki kartları aldı.`;
}

export function pistiStatus(
  view: PistiView,
  me: number | null,
  nameOf: (seat: number) => string,
  /** `captured`: the latest live step captured the pile. */
  local: { card: string | null; dealt: boolean; captured?: boolean },
): StatusLine {
  if (view.phase === "complete" || view.turn === null) return { kind: "finished", text: "Oyun bitti" };
  // Only the live step that captured reports it, so a reload or reconnect replays nothing.
  const detail = local.captured ? captureText(view.lastCapture, nameOf) : null;
  const prefix = local.dealt ? "Yeni el dağıtıldı — " : "";
  if (me !== view.turn) return { kind: "opponent", text: `${prefix}${nameOf(view.turn)} kart oynuyor`, detail };
  if (local.card) return { kind: "confirm", text: `${local.card} seçildi — Oyna ya da Vazgeç`, detail };
  return {
    kind: "mine",
    text: `${prefix}Sıra sende — Kart oyna`,
    detail: detail ?? (view.tableTop ? null : "Yer boş."),
  };
}
