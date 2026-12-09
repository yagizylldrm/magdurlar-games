import type { SatrancPiece, SatrancPromotion, SatrancResultReason } from "@magdurlar/shared/games/satranc";
import { msg } from "@/i18n/index.ts";

/** "white knight" / "beyaz at" — the colour follows the letter's case. */
export function chessPieceLabel(piece: SatrancPiece): string {
  const t = msg().chess;
  const color = piece === piece.toUpperCase() ? "w" : "b";
  const name = t.pieces[piece.toLowerCase() as keyof typeof t.pieces] ?? "";
  return t.pieceName(t.colors[color], name);
}

export function chessPromotionLabel(promotion: SatrancPromotion): string {
  const t = msg().chess;
  return t.pieces[promotion as keyof typeof t.pieces] ?? promotion;
}

export function chessResultLabel(reason: SatrancResultReason): string {
  return msg().chess.results[reason];
}
