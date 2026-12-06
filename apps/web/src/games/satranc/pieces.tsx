import { pieceColor, type SatrancPiece } from "@magdurlar/shared/games/satranc";
import { cn } from "@/lib/cn.ts";

/** In-house SVG chess pieces (45x45 viewBox). Decorative: the surrounding button carries the label. */
const SHAPES: Record<string, string[]> = {
  p: ["M14 37h17v-3H14z", "M16.5 34c0-5 2-9 6-11.5 4 2.5 6 6.5 6 11.5z", "M18 22.5h9v-2.5h-9z"],
  r: ["M11 37h23v-3.5H11z", "M14 33.5l1.5-15h14l1.5 15z", "M12.5 18.5v-7h4v3h4v-3h4v3h4v-3h4v7z"],
  n: ["M13 37h20v-3.5H13z", "M15 33.5c0-6 3-9 7-13l-4.5 2-3 3-3-3 3-6 4-4 1-3 2.5 2c6 1 10.5 6 11.5 13 .5 3 .5 6 0 9z"],
  b: ["M12.5 37h20v-3.5h-20z", "M15.5 33.5c0-7 2.5-12 7-17 4.5 5 7 10 7 17z", "M20.5 21h4M22.5 19v4"],
  q: ["M12 37h21v-3.5H12z", "M13.5 33.5L10.5 15l6.5 9 5.5-13 5.5 13 6.5-9-3 18.5z"],
  k: [
    "M12 37h21v-3.5H12z",
    "M14 33.5c-2.5-7.5.5-12.5 8.5-14.5 8 2 11 7 8.5 14.5z",
    "M21 5.5h3v4h4v3h-4v5h-3v-5h-4v-3h4z",
  ],
};
const TIPS: Record<string, [number, number][]> = {
  q: [
    [10.5, 13.5],
    [17, 22.5],
    [22.5, 9.5],
    [28, 22.5],
    [34.5, 13.5],
  ],
  b: [[22.5, 13]],
  p: [[22.5, 15.5]],
};

export function PieceIcon({ piece, className }: { piece: SatrancPiece; className?: string }) {
  const type = piece.toLowerCase();
  const white = pieceColor(piece) === "w";
  const tone = white ? "fill-cream-50 stroke-felt-950" : "fill-felt-950 stroke-cream-100";
  return (
    <svg viewBox="0 0 45 45" aria-hidden="true" focusable="false" className={cn("size-full", className)}>
      <g className={tone} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round">
        {(SHAPES[type] ?? []).map((d) => (
          <path key={d} d={d} />
        ))}
        {(TIPS[type] ?? []).map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={type === "p" ? 5 : 2.5} />
        ))}
        {type === "n" ? <circle cx={20} cy={15} r={1} className={white ? "fill-felt-950" : "fill-cream-100"} /> : null}
      </g>
    </svg>
  );
}
