import type { ReactNode } from "react";
import { SeatPresence, useSeatOnline } from "@/components/game/presence.tsx";
import { TeamMark } from "@/components/game/team-mark.tsx";
import { Avatar } from "@/components/ui/avatar.tsx";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";

/** A felt table the cards lie on, seen from above. */
export function Felt({
  children,
  className,
  ...rest
}: { children: ReactNode; className?: string } & Record<`data-${string}`, string | number | undefined>) {
  return (
    <div
      {...rest}
      className={cn(
        "rounded-[1.75rem] border border-line bg-[radial-gradient(ellipse_at_50%_45%,var(--color-table-hover),var(--color-table)_58%,var(--color-surface))] p-3 shadow-[inset_0_0_0_6px_rgb(16_21_30/0.35),inset_0_8px_30px_rgb(0_0_0/0.35)] sm:p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A small chip used for table facts (dealer, bid, pass, tricks). Always text, never colour alone. */
export function Chip({
  children,
  tone = "plain",
  className,
}: {
  children: ReactNode;
  tone?: "plain" | "accent";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs leading-tight whitespace-nowrap",
        tone === "accent" ? "bg-accent text-canvas font-medium" : "bg-canvas/70 text-secondary",
        className,
      )}
    >
      {children}
    </span>
  );
}

export interface TableSeatProps {
  name: string;
  isSelf?: boolean;
  isTurn?: boolean;
  team?: number | null;
  score?: number;
  /** Chips under the name (dealer, bid, tricks). */
  chips?: ReactNode;
  /** The face-down hand or other seat content. */
  children?: ReactNode;
  /** Plenty of horizontal room (top and bottom seats): allow longer names. */
  wide?: boolean;
  testId?: string;
  seat?: number;
  className?: string;
}

/**
 * A player's place at the card table: name plate with turn marker (shape and word), team mark and chips,
 * plus the seat's cards. Narrow slots truncate long names; the full name stays in the title.
 */
export function TableSeat({
  name,
  isSelf = false,
  isTurn = false,
  team = null,
  score,
  chips,
  children,
  wide = false,
  testId,
  seat,
  className,
}: TableSeatProps) {
  const t = useT().cards;
  const online = useSeatOnline(seat);
  return (
    <li
      data-testid={testId}
      data-seat={seat}
      data-turn={isTurn}
      data-online={online}
      aria-current={isTurn ? "true" : undefined}
      className={cn("flex min-w-0 flex-col items-center gap-1.5", className)}
    >
      <span
        className={cn(
          "flex max-w-full min-w-0 items-center gap-2 rounded-full border bg-surface/90 py-1 pr-3 pl-1 shadow-sm",
          isTurn ? "border-accent ring-2 ring-accent" : "border-line",
        )}
      >
        <Avatar name={name} size="sm" className={cn("shrink-0", !wide && "max-sm:hidden")} />
        <span className="flex min-w-0 flex-col text-left leading-tight">
          <span
            className={cn(
              wide ? "max-w-[14rem] truncate text-sm" : "max-w-[6.5rem] truncate text-sm sm:max-w-[10rem]",
              isTurn ? "font-semibold text-accent" : "text-fg",
            )}
            title={name}
          >
            {name}
            {isSelf ? <span className="font-normal text-muted"> {t.you}</span> : null}
          </span>
          <SeatPresence seat={seat} />
          {isTurn ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
              <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
                <path d="M2 1 9 5 2 9Z" className="fill-accent" />
              </svg>
              {t.turn}
            </span>
          ) : null}
        </span>
        {score !== undefined ? (
          <span className="pl-1 text-base font-semibold tabular-nums" title={t.score}>
            <span className="sr-only">{t.scoreLabel} </span>
            {score}
          </span>
        ) : null}
      </span>
      {team !== null ? <TeamMark team={team} /> : null}
      {chips ? <span className="flex flex-wrap justify-center gap-1">{chips}</span> : null}
      {children}
    </li>
  );
}
