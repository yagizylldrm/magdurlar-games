import { isFalseJoker, isWild, type TileFace, tileFace } from "@magdurlar/shared/games/okey";
import { msg } from "@/i18n/index.ts";

export function okeyColorName(color: number): string {
  return msg().okey.colors[color] ?? "";
}

/** Spoken name of a tile in the current language, e.g. "Blue 7" / "Mavi 7"; the okey is marked. */
export function tileName(id: number, okey?: TileFace): string {
  const t = msg().okey.tile;
  if (isFalseJoker(id)) return t.falseJoker;
  const face = tileFace(id);
  if (!face) return t.unknown;
  const base = `${okeyColorName(face.color)} ${face.n}`;
  return okey && isWild(id, okey) ? t.wild(base) : base;
}
