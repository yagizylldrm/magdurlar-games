import type { RoomMemberView, RoomSnapshot } from "@magdurlar/shared";
import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar.tsx";
import { PresenceDot } from "@/components/ui/status.tsx";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { TeamMark } from "./team-mark.tsx";

/**
 * One player at a running table. Turn, connection and team are each shown with a shape or a word as well as colour.
 * The test attributes are the contract the e2e suite reads; boards that draw their own seats should keep them.
 */
export function PlayerSeat({
  member,
  isSelf,
  isTurn = false,
  team = null,
  score,
  detail,
  className,
}: {
  member: RoomMemberView;
  isSelf: boolean;
  isTurn?: boolean;
  team?: number | null;
  /** Current total, when the game has one. */
  score?: number;
  /** Game-specific extra line (cards in hand, bid, captured pieces). */
  detail?: ReactNode;
  className?: string;
}) {
  const t = useT().room.seat;
  return (
    <li
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5",
        isTurn && "bg-table ring-2 ring-accent",
        className,
      )}
      data-testid="seat"
      data-user={member.username}
      data-ready={member.ready}
      data-online={member.online}
      data-seat={member.seat}
      data-turn={isTurn}
      aria-current={isTurn ? "true" : undefined}
    >
      <Avatar name={member.displayName} size="sm" className={cn(!member.online && "opacity-60")} />
      <span className="min-w-0">
        <span className="block max-w-32 truncate text-sm font-medium" title={member.displayName}>
          {member.displayName}
          {isSelf ? <span className="font-normal text-muted"> {t.you}</span> : null}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <PresenceDot online={member.online} label={member.online ? t.online : t.offline} />
          {isTurn ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
              <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
                <path d="M2 1 9 5 2 9Z" className="fill-accent" />
              </svg>
              {t.turn}
            </span>
          ) : null}
          {team !== null ? <TeamMark team={team} /> : null}
        </span>
        {detail ? <span className="block text-xs text-muted">{detail}</span> : null}
      </span>
      {score !== undefined ? (
        <span className="ml-auto pl-2 text-base font-semibold tabular-nums" title={t.score}>
          <span className="sr-only">{t.scoreLabel} </span>
          {score}
        </span>
      ) : null}
    </li>
  );
}

/** Seat row under a running game. Hide it once the board itself shows the same people (keep the test attributes there). */
export function PlayerStrip({
  room,
  myId,
  turnUserId = null,
  scores,
}: {
  room: Pick<RoomSnapshot, "members" | "teams">;
  myId: string | undefined;
  /** User whose turn it is, when the game can say. */
  turnUserId?: string | null;
  /** Totals by room seat. */
  scores?: Record<number, number>;
}) {
  const t = useT().room.seat;
  return (
    <ul aria-label={t.players} className="flex flex-wrap gap-x-3 gap-y-2">
      {[...room.members]
        .sort((a, b) => a.seat - b.seat)
        .map((m) => (
          <PlayerSeat
            key={m.userId}
            member={m}
            isSelf={m.userId === myId}
            isTurn={turnUserId === m.userId}
            team={room.teams?.[m.seat] ?? null}
            score={scores?.[m.seat]}
          />
        ))}
    </ul>
  );
}
