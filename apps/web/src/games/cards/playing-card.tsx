import { type CardCode, isRedSuit, parseCard, RANK_SHORT, SUIT_SYMBOL } from "@magdurlar/shared/games/cards";
import type { CSSProperties } from "react";
import { useT } from "@/i18n/index.ts";
import { cardName } from "@/lib/card-label.ts";
import { cn } from "@/lib/cn.ts";

/** Card widths derive from the shared --play-card-w so a hand fits 360 px phones. Height follows the 5:7 ratio. */
const WIDTH = {
  sm: "calc(var(--play-card-w) * 0.78)",
  md: "var(--play-card-w)",
  lg: "calc(var(--play-card-w) * 1.12)",
} as const;

export type CardSize = keyof typeof WIDTH;

/** Pip positions (x, y in %) for the number cards, laid out like a printed deck. */
const PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  2: [
    [61, 20],
    [61, 80],
  ],
  3: [
    [61, 20],
    [61, 50],
    [61, 80],
  ],
  4: [
    [45, 20],
    [77, 20],
    [45, 80],
    [77, 80],
  ],
  5: [
    [45, 20],
    [77, 20],
    [61, 50],
    [45, 80],
    [77, 80],
  ],
  6: [
    [45, 20],
    [77, 20],
    [45, 50],
    [77, 50],
    [45, 80],
    [77, 80],
  ],
  7: [
    [45, 20],
    [77, 20],
    [61, 35],
    [45, 50],
    [77, 50],
    [45, 80],
    [77, 80],
  ],
  8: [
    [45, 20],
    [77, 20],
    [61, 35],
    [45, 50],
    [77, 50],
    [61, 65],
    [45, 80],
    [77, 80],
  ],
  9: [
    [45, 20],
    [77, 20],
    [45, 40],
    [77, 40],
    [61, 50],
    [45, 60],
    [77, 60],
    [45, 80],
    [77, 80],
  ],
  10: [
    [45, 20],
    [77, 20],
    [61, 30],
    [45, 40],
    [77, 40],
    [45, 60],
    [77, 60],
    [61, 70],
    [45, 80],
    [77, 80],
  ],
};

function Corner({ rank, symbol, flipped }: { rank: string; symbol: string; flipped?: boolean }) {
  return (
    <span
      className={cn(
        "absolute flex flex-col items-center leading-none font-bold",
        flipped ? "right-[7%] bottom-[5%] rotate-180" : "top-[5%] left-[7%]",
      )}
    >
      <span className="text-[25cqw] tracking-tighter">{rank}</span>
      <span className="text-[21cqw]">{symbol}</span>
    </span>
  );
}

function CardFace({ code, size }: { code: CardCode; size: CardSize }) {
  const { suit, rank } = parseCard(code);
  const symbol = SUIT_SYMBOL[suit];
  const short = RANK_SHORT[rank];
  const detailed = size !== "sm";
  const pips = detailed ? PIPS[rank] : undefined;
  const court = rank >= 11 && rank <= 13;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "@container relative block aspect-[5/7] w-full overflow-hidden rounded-md border border-paper-edge bg-paper shadow-[0_2px_5px_rgb(0_0_0/0.45)]",
        isRedSuit(suit) ? "text-red-700" : "text-ink",
      )}
    >
      <Corner rank={short} symbol={symbol} />
      {detailed ? <Corner rank={short} symbol={symbol} flipped /> : null}
      {pips ? (
        pips.map(([x, y]) => (
          <span
            key={`${x}-${y}`}
            className={cn(
              "absolute -translate-x-1/2 -translate-y-1/2 text-[21cqw] leading-none",
              y > 50 && "rotate-180",
            )}
            style={{ left: `${x}%`, top: `${y}%` } satisfies CSSProperties}
          >
            {symbol}
          </span>
        ))
      ) : court && detailed ? (
        <span className="absolute inset-x-[30%] inset-y-[16%] flex flex-col items-center justify-between rounded-sm border border-current/50 bg-paper-dim/60 py-[4%] leading-none">
          <span className="text-[20cqw]">{symbol}</span>
          <span className="text-[44cqw] font-bold">{short}</span>
          <span className="rotate-180 text-[20cqw]">{symbol}</span>
        </span>
      ) : (
        <span className="absolute inset-0 flex items-center justify-center pl-[12%] text-[48cqw] leading-none">
          {symbol}
        </span>
      )}
    </span>
  );
}

function CardBack() {
  return (
    <span
      aria-hidden="true"
      className="block aspect-[5/7] w-full rounded-md border-[3px] border-paper bg-table p-[2px] shadow-[0_2px_5px_rgb(0_0_0/0.45)]"
    >
      <span className="block size-full rounded-[3px] border border-accent-dim bg-[repeating-linear-gradient(45deg,transparent_0_4px,rgb(144_183_215/0.35)_4px_5px),repeating-linear-gradient(-45deg,transparent_0_4px,rgb(144_183_215/0.35)_4px_5px)]" />
    </span>
  );
}

export interface PlayingCardProps {
  /** The card to show face up. Omit (or pass null) together with `faceDown` for a card back. */
  code?: CardCode | null;
  faceDown?: boolean;
  size?: CardSize;
  /** Makes the card a button. Without it the card is a static image with an accessible label. */
  onSelect?: () => void;
  disabled?: boolean;
  selected?: boolean;
  /** The rules allow this card right now (dashed outline). */
  legal?: boolean;
  /** Dim a card that cannot be played while the viewer is acting. Never used outside the viewer's turn. */
  dim?: boolean;
  /** Overrides the default aria-label ("Maça As" or "Kapalı kart"). */
  label?: string;
  className?: string;
  testId?: string;
}

/**
 * An accessible playing card. Face-up cards expose `data-card` with their code; face-down cards never
 * carry a code. As a button it is keyboard operable; otherwise it is a labelled image.
 */
export function PlayingCard({
  code = null,
  faceDown = false,
  size = "md",
  onSelect,
  disabled = false,
  selected = false,
  legal = false,
  dim = false,
  label,
  className,
  testId,
}: PlayingCardProps) {
  const t = useT().cards;
  const hidden = faceDown || code === null;
  const ariaLabel = label ?? (hidden ? t.faceDown : cardName(code));
  const visual = hidden ? <CardBack /> : <CardFace code={code} size={size} />;
  const dataCard = hidden ? undefined : code;
  const style = { width: WIDTH[size] } satisfies CSSProperties;

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={onSelect}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-pressed={selected || undefined}
        data-card={dataCard}
        data-testid={testId}
        data-legal={legal || undefined}
        data-selected={selected || undefined}
        style={style}
        className={cn(
          "play-target relative block shrink-0 rounded-md transition-transform motion-safe:duration-150 motion-reduce:transform-none",
          "enabled:hover:z-10 enabled:hover:-translate-y-2 focus-visible:z-10",
          legal && "-translate-y-1",
          selected && "-translate-y-4",
          disabled && "cursor-default",
          "!opacity-100",
          dim && "brightness-75 saturate-50",
          className,
        )}
      >
        {visual}
      </button>
    );
  }
  return (
    <span
      role="img"
      aria-label={ariaLabel}
      data-card={dataCard}
      data-testid={testId}
      style={style}
      className={cn("block shrink-0", className)}
    >
      {visual}
    </span>
  );
}
