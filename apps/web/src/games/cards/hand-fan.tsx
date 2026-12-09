import type { CardCode } from "@magdurlar/shared/games/cards";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useFx } from "@/components/game/feedback.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/index.ts";
import { cardName } from "@/lib/card-label.ts";
import { cn } from "@/lib/cn.ts";
import { useFlip } from "@/lib/use-flip.ts";
import { PlayingCard } from "./playing-card.tsx";
import { useTwoStep } from "./use-two-step.ts";

export interface HandFanProps {
  cards: readonly CardCode[];
  /** Accessible name of the list, e.g. "Elindeki kartlar". */
  label: string;
  /** Cards the rules allow now; null means every card. */
  legal: ReadonlySet<CardCode> | null;
  /** It is the viewer's turn and the game accepts a card. */
  active: boolean;
  /** An action is in flight or the socket is not live. */
  pending: boolean;
  onPlay: (card: CardCode) => void;
  /** Accessible name of a card button; defaults to the bare card name ("Maça As"). */
  actionLabel?: (card: CardCode) => string;
  size?: "md" | "lg";
  testId?: string;
  cardTestId?: string;
  /** Reports the card selected but not yet played (two-step play), for the board's status line. */
  onSelectionChange?: (card: CardCode | null) => void;
}

/**
 * The viewer's own hand as an overlapping fan. Every card stays readable outside the viewer's turn; only
 * cards the rules forbid are dimmed while the viewer is acting. Cards share the row and overlap as far as
 * needed to fit a 360 px phone; below that the row scrolls. On phones a card is selected first, then played
 * with the confirm button; on desktop one click plays.
 */
export function HandFan({
  cards,
  label,
  legal,
  active,
  pending,
  onPlay,
  actionLabel = cardName,
  size = "md",
  testId,
  cardTestId,
  onSelectionChange,
}: HandFanProps) {
  const t = useT().cards;
  const twoStep = useTwoStep();
  const listRef = useRef<HTMLUListElement>(null);
  useFlip(listRef, cards.join());
  const deal = useFx("deal");
  const [selected, setSelected] = useState<CardCode | null>(null);
  const canAct = active && !pending;

  useEffect(() => {
    if (selected !== null && (!canAct || !cards.includes(selected))) setSelected(null);
  }, [selected, canAct, cards]);

  useEffect(() => {
    onSelectionChange?.(selected);
  }, [selected, onSelectionChange]);

  const isLegal = (card: CardCode) => legal === null || legal.has(card);
  const click = (card: CardCode) => {
    if (!twoStep) return onPlay(card);
    // A card is only played by the confirm button: tapping the selected card again just deselects it, so a
    // double tap (or a repeated Enter) never commits a move.
    setSelected(selected === card ? null : card);
  };
  const confirm = () => {
    if (selected === null || !canAct || !isLegal(selected)) return;
    const card = selected;
    setSelected(null);
    onPlay(card);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape deselects; "Vazgeç" is the control.
    <div
      className="flex flex-col gap-1"
      onKeyDown={(e) => {
        if (e.key === "Escape") setSelected(null);
      }}
    >
      <ul
        ref={listRef}
        aria-label={label}
        data-testid={testId}
        className="flex items-end justify-center overflow-x-auto px-3 pt-5 pb-2 [scrollbar-width:thin]"
      >
        {cards.map((card, index) => {
          const playable = canAct && isLegal(card);
          return (
            <li
              key={card}
              data-flip={card}
              style={deal ? ({ "--i": index } as CSSProperties) : undefined}
              className={cn(
                deal && "fx-deal",
                "min-w-[1.35rem] flex-[1_1_0] last:max-w-none last:flex-none",
                size === "lg"
                  ? "max-w-[calc(var(--play-card-w)*1.12+0.5rem)]"
                  : "max-w-[calc(var(--play-card-w)+0.4rem)]",
              )}
            >
              <PlayingCard
                code={card}
                size={size}
                onSelect={() => click(card)}
                disabled={!playable}
                legal={playable}
                dim={canAct && !isLegal(card)}
                selected={selected === card}
                label={actionLabel(card)}
                testId={cardTestId}
              />
            </li>
          );
        })}
      </ul>
      <div
        className={cn("flex items-center justify-center text-sm text-secondary", twoStep ? "min-h-11" : "min-h-6")}
        data-testid="hand-hint"
      >
        {twoStep && selected !== null ? (
          <span className="flex gap-2">
            <Button size="md" disabled={pending} onClick={confirm}>
              {t.playSelected(cardName(selected))}
            </Button>
            <Button
              size="md"
              variant="ghost"
              data-testid="hand-cancel"
              onClick={() => {
                listRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
                setSelected(null);
              }}
            >
              {t.cancel}
            </Button>
          </span>
        ) : canAct ? (
          <span>{twoStep ? t.tapThenConfirm : t.tapToPlay}</span>
        ) : null}
      </div>
    </div>
  );
}
