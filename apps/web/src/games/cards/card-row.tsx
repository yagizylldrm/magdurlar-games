import type { CardCode } from "@magdurlar/shared/games/cards";
import { msg } from "@/i18n/index.ts";
import { cardName } from "@/lib/card-label.ts";
import { cn } from "@/lib/cn.ts";
import { type CardSize, PlayingCard } from "./playing-card.tsx";

export interface CardRowProps {
  cards: readonly CardCode[];
  /** Accessible name of the list, e.g. "Elindeki kartlar". */
  label: string;
  size?: CardSize;
  /** When given, every card is a button that calls it with its code. */
  onPlay?: (card: CardCode) => void;
  disabled?: boolean;
  /** aria-label for a playable card; defaults to "<card> oyna". */
  actionLabel?: (card: CardCode) => string;
  testId?: string;
  cardTestId?: string;
  className?: string;
}

/** A hand of face-up cards laid out in a wrapping row. */
export function CardRow({
  cards,
  label,
  size = "md",
  onPlay,
  disabled = false,
  actionLabel = (card) => msg().cards.play(cardName(card)),
  testId,
  cardTestId,
  className,
}: CardRowProps) {
  return (
    <ul aria-label={label} data-testid={testId} className={cn("flex flex-wrap gap-2", className)}>
      {cards.map((card) => (
        <li key={card}>
          <PlayingCard
            code={card}
            size={size}
            onSelect={onPlay ? () => onPlay(card) : undefined}
            disabled={disabled}
            label={onPlay ? actionLabel(card) : undefined}
            testId={cardTestId}
          />
        </li>
      ))}
    </ul>
  );
}

/** An opponent's hand: overlapping card backs. Only the count is shown, never a card. */
export function FaceDownRow({
  count,
  label,
  size = "sm",
  testId,
}: {
  count: number;
  label: string;
  size?: CardSize;
  testId?: string;
}) {
  // Tighter overlap for big hands so 13 backs stay narrower than a phone's side column.
  const step = count > 8 ? 0.82 : count > 5 ? 0.7 : 0.55;
  return (
    <div role="img" aria-label={label} data-testid={testId} data-count={count} className="min-h-6">
      <div className="flex max-sm:hidden">
        {Array.from({ length: count }, (_, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: face-down cards are interchangeable
            key={i}
            aria-hidden="true"
            style={i === 0 ? undefined : { marginLeft: `calc(var(--play-card-w) * -${step} * 0.78)` }}
          >
            <PlayingCard faceDown size={size} />
          </span>
        ))}
      </div>
      {/* Phones: a short stack and the count, so a 13-card hand does not take a third of the table. */}
      <div aria-hidden="true" className="hidden items-center justify-center gap-1.5 max-sm:flex">
        <span className="flex">
          {Array.from({ length: Math.min(count, 3) }, (_, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: face-down cards are interchangeable
              key={i}
              style={i === 0 ? undefined : { marginLeft: "calc(var(--play-card-w) * -0.5)" }}
            >
              <PlayingCard faceDown size="sm" />
            </span>
          ))}
        </span>
        <span className="text-xs font-medium tabular-nums text-secondary">×{count}</span>
      </div>
    </div>
  );
}
