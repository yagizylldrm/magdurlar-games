import { pieceColor, type SatrancPiece } from "@magdurlar/shared/games/satranc";
import { cn } from "@/lib/cn.ts";

/**
 * In-house SVG chess pieces (45x45 viewBox): Staunton-style silhouettes with a plinth, shaded fills and
 * an inner highlight so both colours read on both square colours. Decorative: the surrounding button
 * carries the accessible label. The gradients live in one <PieceDefs/> rendered once per board.
 * Artwork colours are fixed on purpose (they must not change with the UI theme).
 */
const PLINTH = "M11.5 38.8c0-2.4 1.7-4 3.6-4.5h14.8c1.9.5 3.6 2.1 3.6 4.5z";

interface Shape {
  /** Path data, filled and outlined. */
  d: string;
  /** Extra highlight stroke drawn on top (path data). */
  shine?: string;
}

const SHAPES: Record<string, Shape[]> = {
  p: [
    { d: "M16.8 34.3c.1-5.2 1.7-8.7 5.7-11.3 4 2.6 5.6 6.1 5.7 11.3z", shine: "M19.4 32c.2-3 1.1-5 2.6-6.4" },
    {
      d: "M15.6 22.6a1.1 1.1 0 0 1 1.1-1.1h11.6a1.1 1.1 0 0 1 1.1 1.1v1.2a1.1 1.1 0 0 1-1.1 1.1H16.7a1.1 1.1 0 0 1-1.1-1.1z",
    },
    { d: "M22.5 8.4a5 5 0 1 1 0 10 5 5 0 0 1 0-10z", shine: "M20 12.2a3 3 0 0 1 2.4-2" },
  ],
  r: [
    { d: "M15.2 34.3l1.5-12.6h11.6l1.5 12.6z", shine: "M18.4 32.6l.8-8.6" },
    { d: "M13.6 22.4a1 1 0 0 1 1-1h15.8a1 1 0 0 1 1 1v2.4H13.6z" },
    {
      d: "M13.8 20.4v-9.2h4.1v2.8h2.7v-2.8h4.8v2.8h2.7v-2.8h4.1v9.2z",
      shine: "M15.6 19v-6",
    },
  ],
  n: [
    {
      d: "M14.4 34.3c.1-6.6 2.2-10.1 5.7-13.6l-5.4 2.6c-1.2.6-2.5.3-3.1-.8-.7-1.2-.4-2.6.7-3.6l7.8-8.2c.9-1 1.6-2.2 1.7-3.9l2.4 2c1.4-.6 2.6-.5 3.7.1 5.6 3 9.4 8.9 9.6 17.1l.2 11.9z",
      shine: "M23 11.2c4.4 1.4 8 6.3 8.6 12.6",
    },
    { d: "M17.6 18.3l1.4-.9", shine: "M17.6 18.3l1.4-.9" },
  ],
  b: [
    { d: "M16.6 34.3c.1-4.9 1.8-7.9 5.9-10.6 4.1 2.7 5.8 5.7 5.9 10.6z", shine: "M19.2 32c.2-2.6 1-4.4 2.4-5.8" },
    { d: "M15.2 23.6a1 1 0 0 1 1-1h12.6a1 1 0 0 1 1 1v1.4a1 1 0 0 1-1 1H16.2a1 1 0 0 1-1-1z" },
    {
      d: "M22.5 8.8c4.2 2.8 7 6.4 7 10.1 0 2.6-2.4 3.9-7 3.9s-7-1.3-7-3.9c0-3.7 2.8-7.3 7-10.1z",
      shine: "M19.4 18.8c.2-2.4 1.2-4.2 3-5.8",
    },
    { d: "M22.5 4.6a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6z" },
    { d: "M22.5 13.4l3.3 3.4", shine: "M22.5 13.4l3.3 3.4" },
  ],
  q: [
    {
      d: "M14.6 34.3L10.8 16.6l6.6 7.2 2.8-12 2.3 11.4 2.3-11.4 2.8 12 6.6-7.2-3.8 17.7z",
      shine: "M16.4 31.6l-2.2-9.4",
    },
    { d: "M14.2 31.4h16.6v3H14.2z" },
    { d: "M10.8 12.6a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z" },
    { d: "M18.7 8.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z" },
    { d: "M22.5 5.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z" },
    { d: "M26.3 8.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z" },
    { d: "M34.2 12.6a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z" },
  ],
  k: [
    {
      d: "M14.4 34.3c-2.8-7.4.2-12.2 8.1-14.4 7.9 2.2 10.9 7 8.1 14.4z",
      shine: "M17 31.8c-1-4 .6-6.6 3.6-8.2",
    },
    { d: "M14.6 31.4h15.8v3H14.6z" },
    { d: "M21.2 3.8h2.6v3.2h3.2v2.6h-3.2v3.4h-2.6V9.6H18V7h3.2z" },
    { d: "M17.6 15.6c1.2-2.1 3-3.2 4.9-3.2s3.7 1.1 4.9 3.2c1.4 2.6.2 5.6-4.9 5.6s-6.3-3-4.9-5.6z" },
  ],
};

/** Shared gradients: render once per board (the pieces reference them by id). */
export function PieceDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" className="pointer-events-none absolute">
      <defs>
        <linearGradient id="mg-piece-w" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fffdf6" />
          <stop offset="1" stopColor="#cdbf9d" />
        </linearGradient>
        <linearGradient id="mg-piece-b" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5c6975" />
          <stop offset="1" stopColor="#111820" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function PieceIcon({ piece, className }: { piece: SatrancPiece; className?: string }) {
  const type = piece.toLowerCase();
  const white = pieceColor(piece) === "w";
  const fill = white ? "url(#mg-piece-w)" : "url(#mg-piece-b)";
  const outline = white ? "#16211b" : "#e9e1cc";
  const shine = white ? "#ffffff" : "#aab6c2";
  const shapes = SHAPES[type] ?? [];
  return (
    <svg
      viewBox="0 0 45 45"
      aria-hidden="true"
      focusable="false"
      className={cn("size-full drop-shadow-[0_1.5px_1px_rgba(0,0,0,0.45)]", className)}
    >
      <g fill={fill} stroke={outline} strokeWidth={1.35} strokeLinejoin="round" strokeLinecap="round">
        <path d={PLINTH} />
        {shapes.map((s) => (
          <path key={s.d} d={s.d} />
        ))}
      </g>
      <g fill="none" stroke={shine} strokeWidth={1} strokeLinecap="round" opacity={0.75}>
        <path d="M15.2 36.6h14.6" />
        {shapes.map((s) => (s.shine ? <path key={s.shine} d={s.shine} /> : null))}
      </g>
      {type === "n" ? <circle cx={20.9} cy={15.9} r={1.15} fill={outline} /> : null}
    </svg>
  );
}
