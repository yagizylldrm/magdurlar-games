import { cn } from "@/lib/cn.ts";
import { AMBER, BLACK, BLUE, DIAMOND, HEART, PlayCard, RED, SPADE, Tile } from "./game-art.tsx";

/**
 * Landing composition: the things that sit on an evening table (a fan of cards, dice, a rack of tiles, a stack
 * of draughts) on a round table top. Decorative; same flat style and colours as the game illustrations.
 */
export function HeroArt({ className }: { className?: string }) {
  const pip = (cx: number, cy: number) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="3" className="fill-ink" />;
  return (
    <svg viewBox="0 0 480 360" className={cn("block", className)} aria-hidden="true" focusable="false">
      <ellipse cx="240" cy="190" rx="228" ry="160" className="fill-surface" />
      <ellipse cx="240" cy="190" rx="196" ry="132" className="fill-table" />
      <ellipse
        cx="240"
        cy="190"
        rx="196"
        ry="132"
        className="fill-none stroke-accent-dim"
        strokeWidth="2"
        strokeDasharray="2 9"
        strokeLinecap="round"
      />
      <g transform="translate(96 54) scale(1.7)">
        <PlayCard x={0} y={20} rot={-16} rank="A" suit={SPADE} red={false} />
        <PlayCard x={26} y={8} rot={-2} rank="K" suit={HEART} red />
        <PlayCard x={54} y={14} rot={14} rank="10" suit={DIAMOND} red />
      </g>
      <g transform="translate(76 252) scale(1.15)">
        {[
          { n: "7", tone: RED },
          { n: "8", tone: BLUE },
          { n: "9", tone: BLACK },
          { n: "9", tone: AMBER },
        ].map((t, i) => (
          <Tile
            key={t.n + t.tone}
            x={i * 31}
            y={i % 2 === 0 ? 0 : 4}
            rot={i % 2 === 0 ? -3 : 2}
            n={t.n}
            tone={t.tone}
          />
        ))}
      </g>
      <g transform="translate(318 74) rotate(-10)">
        <rect width="52" height="52" rx="9" className="fill-paper stroke-paper-edge" strokeWidth="2" />
        {[
          [14, 14],
          [38, 14],
          [14, 26],
          [38, 26],
          [14, 38],
          [38, 38],
        ].map(([x, y]) => pip(x ?? 0, y ?? 0))}
      </g>
      <g transform="translate(356 128) rotate(12)">
        <rect width="52" height="52" rx="9" className="fill-paper stroke-paper-edge" strokeWidth="2" />
        {[
          [14, 14],
          [38, 38],
          [26, 26],
        ].map(([x, y]) => pip(x ?? 0, y ?? 0))}
      </g>
      {[0, 1, 2, 3].map((i) => (
        <g key={i}>
          <ellipse cx="344" cy={286 - i * 12} rx="30" ry="12" className="fill-paper-edge" />
          <ellipse
            cx="344"
            cy={281 - i * 12}
            rx="30"
            ry="12"
            className="fill-paper stroke-paper-edge"
            strokeWidth="1.5"
          />
        </g>
      ))}
      {[0, 1].map((i) => (
        <g key={i}>
          <ellipse cx="404" cy={274 - i * 12} rx="30" ry="12" className="fill-ink" />
          <ellipse
            cx="404"
            cy={269 - i * 12}
            rx="30"
            ry="12"
            className="fill-ink stroke-paper-edge"
            strokeWidth="1.5"
          />
        </g>
      ))}
    </svg>
  );
}

/** 404: an empty table with one card lying face down. */
export function EmptyTableArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 160" className={cn("block", className)} aria-hidden="true" focusable="false">
      <ellipse cx="120" cy="86" rx="112" ry="66" className="fill-surface" />
      <ellipse cx="120" cy="86" rx="92" ry="52" className="fill-table" />
      <g transform="translate(98 56) rotate(-14 22 31)">
        <rect width="44" height="62" rx="5" className="fill-surface stroke-accent-dim" strokeWidth="1.5" />
        <rect x="5" y="5" width="34" height="52" rx="2.500" className="fill-none stroke-accent-dim" strokeWidth="1.5" />
        <path d="M22 14 31 31 22 48 13 31Z" className="fill-accent-dim" />
      </g>
    </svg>
  );
}
