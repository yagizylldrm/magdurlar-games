import { type SatrancPublicView, seatOfColor } from "@magdurlar/shared/games/satranc";
import type { StatusLine } from "../common/status.ts";

/** What the player should do now, from the projection and this browser's unsent choice. */
export function satrancStatus(
  view: SatrancPublicView,
  me: number | null,
  nameOf: (seat: number) => string,
  local: { preview: string | null; selected: string | null },
): StatusLine {
  if (view.result) return { kind: "finished", text: "Oyun bitti" };
  const active = seatOfColor(view.white, view.turn);
  if (me !== null && view.drawOffer !== null && view.drawOffer !== me) {
    return { kind: "mine", text: "Beraberlik teklifine yanıt ver", detail: `${nameOf(view.drawOffer)} teklif etti.` };
  }
  const san = view.history.at(-1)?.san ?? "";
  if (me !== active) {
    return {
      kind: "opponent",
      text: view.drawOffer === me && me !== null ? "Beraberlik teklifin yanıt bekliyor" : "Rakibin hamlesi bekleniyor",
      detail: view.check ? `${nameOf(active)} şah altında.` : null,
    };
  }
  if (local.preview) {
    return { kind: "confirm", text: `Hamle hazır: ${local.preview} — Gönder ya da Vazgeç` };
  }
  const took = san.includes("x") ? "Rakibin taşını aldı." : null;
  if (view.check) {
    return { kind: "mine", text: "Şah altındasın — Şahını koru", detail: "Yalnızca şahı kurtaran hamleler oynanır." };
  }
  if (local.selected) return { kind: "mine", text: `${local.selected} seçildi — Hedef kareyi seç` };
  return { kind: "mine", text: "Sıra sende — Hamleni yap", detail: took };
}
