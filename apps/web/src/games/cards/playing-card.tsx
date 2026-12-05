import { type CardCode, cardLabel, isRedSuit, parseCard, RANK_SHORT, SUIT_SYMBOL } from "@magdurlar/shared/games/cards";
import { cn } from "@/lib/cn.ts";

const SIZE = {
  sm: "h-14 w-10 text-xs",
  md: "h-20 w-14 text-sm",
  lg: "h-24 w-16 text-base",
} as const;

export type CardSize = keyof typeof SIZE;

interface FaceProps {
  code: CardCode;
  size: CardSize;
}

function CardFace({ code, size }: FaceProps) {
  const { suit, rank } = parseCard(code);
  const tone = isRedSuit(suit) ? "text-red-700" : "text-felt-950";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex flex-col justify-between rounded-md border border-cream-500 bg-cream-50 p-1 font-semibold shadow-sm",
        SIZE[size],
        tone,
      )}
    >
      <span className="leading-none">
        {RANK_SHORT[rank]}
        <span className="ml-0.5">{SUIT_SYMBOL[suit]}</span>
      </span>
      <span className="self-center text-xl leading-none">{SUIT_SYMBOL[suit]}</span>
      <span className="rotate-180 self-end leading-none">
        {RANK_SHORT[rank]}
        <span className="ml-0.5">{SUIT_SYMBOL[suit]}</span>
      </span>
    </span>
  );
}

function CardBack({ size }: { size: CardSize }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block rounded-md border border-brass-500 bg-felt-700 bg-[repeating-linear-gradient(45deg,transparent,transparent_4px,rgb(194_142_53/0.35)_4px,rgb(194_142_53/0.35)_6px)] shadow-sm",
        SIZE[size],
      )}
    />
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
  label,
  className,
  testId,
}: PlayingCardProps) {
  const hidden = faceDown || code === null;
  const ariaLabel = label ?? (hidden ? "Kapalı kart" : cardLabel(code));
  const visual = hidden ? <CardBack size={size} /> : <CardFace code={code} size={size} />;
  const dataCard = hidden ? undefined : code;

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
        className={cn(
          "rounded-md transition-transform motion-safe:duration-150 enabled:hover:-translate-y-1 enabled:focus-visible:-translate-y-1 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transform-none",
          selected && "-translate-y-2 ring-2 ring-brass-300",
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
      className={cn("inline-block", className)}
    >
      {visual}
    </span>
  );
}
