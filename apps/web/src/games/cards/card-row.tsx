import type { CardCode } from "@magdurlar/shared/games/cards";
import { cardLabel } from "@magdurlar/shared/games/cards";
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
  actionLabel = (card) => `${cardLabel(card)} oyna`,
  testId,
  cardTestId,
  className,
}: CardRowProps) {
  return (
    <ul aria-label={label} data-testid={testId} className={cn("flex min-h-20 flex-wrap gap-2", className)}>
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

/** A row of face-down cards (e.g. an opponent's hand), showing only the count. */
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
  return (
    <div role="img" aria-label={label} data-testid={testId} data-count={count} className="flex min-h-14 -space-x-6">
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: face-down cards are interchangeable
        <span key={i} aria-hidden="true">
          <PlayingCard faceDown size={size} />
        </span>
      ))}
    </div>
  );
}
