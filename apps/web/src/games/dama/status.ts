import type { DamaSpectatorView } from "@magdurlar/shared/games/dama";
import type { StatusLine } from "../common/status.ts";

export function damaStatus(
  view: DamaSpectatorView,
  me: number | null,
  nameOf: (seat: number) => string,
  local: { preview: string | null; steps: number; confirmDraw: boolean; captured?: boolean },
): StatusLine {
  if (view.result) return { kind: "finished", text: "Oyun bitti" };
  if (local.confirmDraw) return { kind: "confirm", text: "Beraberlik teklifi gönderilsin mi?" };
  if (me !== null && view.drawOffer !== null && view.drawOffer !== me) {
    return { kind: "mine", text: "Beraberlik teklifine yanıt ver", detail: `${nameOf(view.drawOffer)} teklif etti.` };
  }
  const taken = view.lastMove?.captured.length ?? 0;
  const lastTaken = local.captured && taken > 0 ? `${nameOf(1 - view.turn)} ${taken} taş aldı.` : null;
  if (me !== view.turn) {
    return {
      kind: "opponent",
      text: view.drawOffer === me && me !== null ? "Beraberlik teklifin yanıt bekliyor" : "Rakibin hamlesi bekleniyor",
      detail: lastTaken,
    };
  }
  if (local.preview) return { kind: "confirm", text: `Hamle hazır: ${local.preview} — Gönder ya da Vazgeç` };
  const must = view.legalMoves[0]?.captures ?? 0;
  if (local.steps > 1) {
    return { kind: "mine", text: "Almaya devam et — sonraki kareyi seç", detail: `${local.steps - 1}/${must} taş.` };
  }
  if (must > 0) {
    return {
      kind: "mine",
      text: "Sıra sende — Taş almak zorunlu",
      detail: `En çok taş alan hamle zorunlu: ${must} taş.`,
    };
  }
  return { kind: "mine", text: "Sıra sende — Hamleni yap", detail: lastTaken };
}
