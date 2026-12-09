import type { ReactNode } from "react";
import { SeatPresence, useSeatOnline } from "@/components/game/presence.tsx";
import { Avatar } from "@/components/ui/avatar.tsx";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";

/**
 * One player drawn on the board table: avatar, name (truncated, full name in the tooltip), colour swatch and
 * a short detail line. Used by the board games, which know seats and names but not presence or teams.
 */
export function PlayerPlate({
  name,
  seat,
  isSelf,
  isTurn,
  swatch,
  detail,
  trailing,
  testId,
  className,
}: {
  name: string;
  seat: number;
  isSelf: boolean;
  isTurn: boolean;
  swatch?: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
  testId?: string;
  className?: string;
}) {
  const t = useT().chess;
  const online = useSeatOnline(seat);
  return (
    <div
      data-testid={testId}
      data-turn={isTurn}
      data-online={online}
      className={cn(
        "flex min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5",
        isTurn ? "bg-table ring-2 ring-accent" : "bg-surface",
        className,
      )}
    >
      <Avatar name={name} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
          <span className="truncate" title={name}>
            {name}
            {isSelf ? <span className="font-normal text-muted"> {t.you}</span> : null}
          </span>
          {isTurn ? (
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent"
            >
              <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
                <path d="M2 1 9 5 2 9Z" className="fill-accent" />
              </svg>
              {t.turn}
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted">
          <SeatPresence seat={seat} />
          {swatch}
          {detail}
        </span>
      </span>
      {trailing}
    </div>
  );
}
