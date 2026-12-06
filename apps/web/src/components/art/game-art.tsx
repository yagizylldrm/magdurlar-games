// biome-ignore-all lint/suspicious/noArrayIndexKey: the lists below are static decorative geometry and never reorder
import type { ReactNode } from "react";
import { cn } from "@/lib/cn.ts";

/**
 * Original game illustrations, one per catalog id. Shared 160x120 canvas, shared geometry (cards 44x62, tiles
 * 26x36, 3-unit strokes). Colours are game artwork: paper/ink/table tokens plus the fixed Okey tile hues, so they
 * never depend on the application theme. Decorative: the parent supplies the accessible name.
 */

export const SPADE =
  "M12 1.5C9.4 6.4 3 8.6 3 14.2c0 3 2.3 4.8 4.8 4.8 1.5 0 2.8-.7 3.6-1.9L10.4 22h3.2l-1-4.9c.8 1.2 2.1 1.9 3.6 1.9 2.5 0 4.8-1.8 4.8-4.8C21 8.6 14.6 6.4 12 1.5Z";
export const DIAMOND = "M12 1.5 20.5 12 12 22.5 3.5 12Z";
export const HEART =
  "M12 21.5C5.2 16 2.5 12.6 2.5 8.7 2.5 5.9 4.6 3.8 7.3 3.8c1.8 0 3.6 1 4.7 2.8 1.1-1.8 2.9-2.8 4.7-2.8 2.7 0 4.8 2.1 4.8 4.9 0 3.9-2.7 7.3-9.5 12.8Z";

export function Suit({
  d,
  x,
  y,
  size,
  className,
}: {
  d: string;
  x: number;
  y: number;
  size: number;
  className: string;
}) {
  return <path d={d} className={className} transform={`translate(${x} ${y}) scale(${size / 24})`} />;
}

function Card({
  x,
  y,
  rot = 0,
  children,
  back = false,
}: {
  x: number;
  y: number;
  rot?: number;
  children?: ReactNode;
  back?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot} 22 31)`}>
      <rect
        width="44"
        height="62"
        rx="5"
        className={back ? "fill-table stroke-accent-dim" : "fill-paper stroke-paper-edge"}
        strokeWidth="1.5"
      />
      {back ? (
        <>
          <rect x="5" y="5" width="34" height="52" rx="2.5" className="fill-none stroke-accent-dim" strokeWidth="1.5" />
          <path d="M22 14 31 31 22 48 13 31Z" className="fill-accent-dim" />
        </>
      ) : (
        children
      )}
    </g>
  );
}

export function Tile({
  x,
  y,
  rot = 0,
  n,
  tone,
  joker = false,
}: {
  x: number;
  y: number;
  rot?: number;
  n?: string;
  tone?: string;
  joker?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot} 13 18)`}>
      <rect width="26" height="36" rx="4" className="fill-paper stroke-paper-edge" strokeWidth="1.5" />
      <rect x="2" y="30" width="22" height="4" rx="2" className="fill-paper-dim" />
      {joker ? (
        <path d="M13 8l2.6 5.4 5.9.8-4.3 4.1 1 5.8L13 21.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8Z" className="fill-tile-wild" />
      ) : (
        <>
          <text x="13" y="21" textAnchor="middle" fontSize="17" fontWeight="800" className={tone}>
            {n}
          </text>
          <circle cx="13" cy="27" r="1.8" className={tone?.replace("fill-", "fill-")} />
        </>
      )}
    </g>
  );
}

export const RED = "fill-red-600";
export const BLUE = "fill-sky-700";
export const BLACK = "fill-neutral-900";
export const AMBER = "fill-amber-600";

function Pisti() {
  return (
    <>
      <Card x={34} y={36} rot={-18} back />
      <Card x={62} y={30} rot={4}>
        <text x="7" y="19" fontSize="16" fontWeight="800" className="fill-ink">
          V
        </text>
        <Suit d={HEART} x={22} y={5} size={16} className="fill-red-700" />
        <Suit d={HEART} x={9} y={25} size={26} className="fill-red-700" />
      </Card>
      <Card x={90} y={40} rot={20}>
        <text x="7" y="19" fontSize="16" fontWeight="800" className="fill-ink">
          A
        </text>
        <Suit d={SPADE} x={9} y={25} size={26} className="fill-ink" />
      </Card>
    </>
  );
}

function Satranc() {
  return (
    <>
      {Array.from({ length: 16 }, (_, i) => {
        const col = i % 8,
          row = Math.floor(i / 8);
        return (
          <rect
            key={i}
            x={16 + col * 16}
            y={92 + row * 14}
            width="16"
            height="14"
            className={(col + row) % 2 === 0 ? "fill-paper-dim" : "fill-table"}
          />
        );
      })}
      <g transform="translate(46 8) scale(0.9)">
        <path
          d="M22 82V74c0-8 5-13 11-19-7-3-14-9-14-19C19 20 33 6 54 4l-2 10 9-8c13 4 21 19 19 36-1.200 10-6 19-6 27v13Z"
          className="fill-paper stroke-ink"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d="M33 55c4-5 9-7 14-7" className="fill-none stroke-ink" strokeWidth="3" strokeLinecap="round" />
        <circle cx="46" cy="30" r="3.4" className="fill-ink" />
        <path d="M60 14c-4 6-6 13-5 21" className="fill-none stroke-paper-edge" strokeWidth="3" strokeLinecap="round" />
      </g>
      <rect x="40" y="82" width="80" height="10" rx="2" className="fill-ink stroke-paper" strokeWidth="2" />
    </>
  );
}

function Tavla() {
  const pts = [0, 1, 2, 3, 4, 5];
  return (
    <>
      <rect x="10" y="12" width="140" height="96" rx="6" className="fill-table" />
      <rect x="77" y="12" width="6" height="96" className="fill-ink" />
      {pts.map((i) => {
        const x = 14 + i * 21 + (i > 2 ? 12 : 0);
        return (
          <g key={i}>
            <path
              d={`M${x} 106 L${x + 10} 66 L${x + 20} 106Z`}
              className={i % 2 === 0 ? "fill-accent-dim" : "fill-paper-dim"}
            />
            <path
              d={`M${x} 14 L${x + 10} 54 L${x + 20} 14Z`}
              className={i % 2 === 1 ? "fill-accent-dim" : "fill-paper-dim"}
            />
          </g>
        );
      })}
      {[0, 1, 2].map((i) => (
        <circle key={`w${i}`} cx={24} cy={96 - i * 17} r="8" className="fill-paper stroke-paper-edge" strokeWidth="2" />
      ))}
      {[0, 1].map((i) => (
        <circle key={`b${i}`} cx={108} cy={24 + i * 17} r="8" className="fill-ink stroke-paper-edge" strokeWidth="2" />
      ))}
      <g transform="translate(112 62) rotate(-12)">
        <rect width="22" height="22" rx="4" className="fill-paper stroke-paper-edge" strokeWidth="1.5" />
        {[
          [6, 6],
          [16, 16],
          [11, 11],
        ].map(([cx, cy]) => (
          <circle key={`${cx}${cy}`} cx={cx} cy={cy} r="2.1" className="fill-ink" />
        ))}
      </g>
      <g transform="translate(131 70) rotate(10)">
        <rect width="22" height="22" rx="4" className="fill-paper stroke-paper-edge" strokeWidth="1.5" />
        {[
          [6, 6],
          [16, 6],
          [6, 16],
          [16, 16],
        ].map(([cx, cy]) => (
          <circle key={`${cx}${cy}`} cx={cx} cy={cy} r="2.1" className="fill-ink" />
        ))}
      </g>
    </>
  );
}

function Dama() {
  const n = 8;
  const cell = 13;
  const ox = 28;
  const oy = 8;
  const disc = (c: number, r: number, white: boolean) => (
    <circle
      key={`${c}-${r}`}
      cx={ox + c * cell + cell / 2}
      cy={oy + r * cell + cell / 2}
      r="4.8"
      className={white ? "fill-paper stroke-paper-edge" : "fill-ink stroke-paper-edge"}
      strokeWidth="1.2"
    />
  );
  return (
    <>
      {Array.from({ length: n * n }, (_, i) => {
        const c = i % n;
        const r = Math.floor(i / n);
        return (
          <rect
            key={i}
            x={ox + c * cell}
            y={oy + r * cell}
            width={cell}
            height={cell}
            className={(c + r) % 2 === 0 ? "fill-table" : "fill-surface"}
          />
        );
      })}
      {[1, 2].flatMap((r) => Array.from({ length: n }, (_, c) => disc(c, r, false)))}
      {[5, 6].flatMap((r) => Array.from({ length: n }, (_, c) => disc(c, r, true)))}
      <g transform={`translate(${ox + 3 * cell + cell / 2} ${oy + 3 * cell + cell / 2})`}>
        <circle r="5.4" className="fill-paper stroke-accent" strokeWidth="1.8" />
        <path d="M-3.200 2V-1.800l1.600 1.800L0-2.800l1.600 3L3.200-1.800V2Z" className="fill-ink" />
      </g>
    </>
  );
}

function OkeyRack({ tiles }: { tiles: { n?: string; tone?: string; joker?: boolean }[] }) {
  return (
    <>
      <rect x="8" y="30" width="144" height="60" rx="6" className="fill-table" />
      <rect x="8" y="84" width="144" height="6" rx="3" className="fill-accent-dim" />
      {tiles.map((t, i) => (
        <Tile
          key={i}
          x={14 + i * 28}
          y={i % 2 === 0 ? 38 : 42}
          rot={i % 2 === 0 ? -3 : 2}
          n={t.n}
          tone={t.tone}
          joker={t.joker}
        />
      ))}
    </>
  );
}

function Okey() {
  return (
    <OkeyRack
      tiles={[
        { n: "7", tone: RED },
        { n: "8", tone: BLUE },
        { n: "9", tone: BLACK },
        { n: "9", tone: AMBER },
        { joker: true },
      ]}
    />
  );
}

function Meld({ x, y, tiles }: { x: number; y: number; tiles: { n: string; tone: string }[] }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {tiles.map((t, i) => (
        <g key={t.n + t.tone} transform={`translate(${i * 23} 0) scale(0.8)`}>
          <rect width="26" height="36" rx="4" className="fill-paper stroke-paper-edge" strokeWidth="1.5" />
          <text x="13" y="24" textAnchor="middle" fontSize="18" fontWeight="800" className={t.tone}>
            {t.n}
          </text>
          <circle cx="13" cy="30" r="1.8" className={t.tone} />
        </g>
      ))}
    </g>
  );
}

function Okey101() {
  return (
    <>
      <rect x="6" y="10" width="148" height="52" rx="6" className="fill-table" />
      <Meld
        x={12}
        y={16}
        tiles={[
          { n: "7", tone: BLUE },
          { n: "8", tone: BLUE },
          { n: "9", tone: BLUE },
        ]}
      />
      <Meld
        x={86}
        y={16}
        tiles={[
          { n: "5", tone: RED },
          { n: "5", tone: BLACK },
          { n: "5", tone: AMBER },
        ]}
      />
      <g transform="translate(34 76)">
        <rect width="92" height="36" rx="6" className="fill-accent" />
        <text x="46" y="27" textAnchor="middle" fontSize="24" fontWeight="900" className="fill-canvas">
          101
        </text>
      </g>
    </>
  );
}

export function PlayCard({
  x,
  y,
  rot,
  rank,
  suit,
  red,
}: {
  x: number;
  y: number;
  rot: number;
  rank: string;
  suit: string;
  red: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot} 22 31)`}>
      <rect width="44" height="62" rx="5" className="fill-paper stroke-paper-edge" strokeWidth="1.5" />
      <text x="6" y="18" fontSize="15" fontWeight="800" className={red ? "fill-red-700" : "fill-ink"}>
        {rank}
      </text>
      <Suit d={suit} x={10} y={26} size={26} className={red ? "fill-red-700" : "fill-ink"} />
    </g>
  );
}

function IhaleliBatak() {
  return (
    <>
      <PlayCard x={10} y={24} rot={-10} rank="A" suit={SPADE} red={false} />
      <PlayCard x={44} y={16} rot={0} rank="K" suit={HEART} red />
      <PlayCard x={78} y={24} rot={10} rank="10" suit={DIAMOND} red />
      <g transform="translate(122 80)">
        <rect width="34" height="34" rx="4" className="fill-accent" />
        <text x="17" y="26" textAnchor="middle" fontSize="22" fontWeight="900" className="fill-canvas">
          7
        </text>
      </g>
    </>
  );
}

function EsliBatak() {
  const back = (x: number, y: number, rot: number, partner: boolean) => (
    <g transform={`translate(${x} ${y}) rotate(${rot} 11 15)`}>
      <rect
        width="22"
        height="30"
        rx="3"
        className={partner ? "fill-table stroke-accent" : "fill-table stroke-accent-dim"}
        strokeWidth={partner ? 2.5 : 1.5}
      />
      <path d="M11 8 16 15 11 22 6 15Z" className={partner ? "fill-accent" : "fill-accent-dim"} />
    </g>
  );
  const face = (x: number, y: number, rot: number, suit: string, red: boolean) => (
    <g transform={`translate(${x} ${y}) rotate(${rot} 8 11)`}>
      <rect width="16" height="22" rx="2.500" className="fill-paper stroke-paper-edge" strokeWidth="1" />
      <Suit d={suit} x={3} y={5} size={10} className={red ? "fill-red-700" : "fill-ink"} />
    </g>
  );
  return (
    <>
      <circle cx="80" cy="60" r="36" className="fill-table" />
      <path d="M80 36v48" className="stroke-accent" strokeWidth="2" strokeDasharray="1 5" strokeLinecap="round" />
      {back(69, 3, 0, true)}
      {back(69, 87, 0, true)}
      {back(18, 45, 90, false)}
      {back(120, 45, 90, false)}
      {face(72, 40, -4, SPADE, false)}
      {face(72, 58, 5, SPADE, false)}
      {face(56, 49, 80, HEART, true)}
      {face(88, 49, 100, DIAMOND, true)}
    </>
  );
}

const ART: Record<string, () => ReactNode> = {
  pisti: Pisti,
  satranc: Satranc,
  tavla: Tavla,
  dama: Dama,
  okey: Okey,
  "okey-101": Okey101,
  "ihaleli-batak": IhaleliBatak,
  "esli-batak": EsliBatak,
};

export const GAME_ART_IDS = Object.keys(ART);

export function hasGameArt(id: string): boolean {
  return Object.hasOwn(ART, id);
}

/** Decorative illustration for a catalog game id; renders nothing for an unknown id. */
export function GameArt({ id, className }: { id: string; className?: string }) {
  const Art = Object.hasOwn(ART, id) ? ART[id] : undefined;
  if (!Art) return null;
  return (
    <svg viewBox="0 0 160 120" className={cn("block", className)} aria-hidden="true" focusable="false">
      <Art />
    </svg>
  );
}
