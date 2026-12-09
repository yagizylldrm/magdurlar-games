import type { ReactNode, Ref } from "react";
import { useConfirmedEvents, useFx } from "@/components/game/feedback.tsx";
import { usePresence } from "@/components/game/presence.tsx";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { overlayStatus, type StatusLine } from "./status.ts";
import { TurnIndicator } from "./turn-indicator.tsx";
import type { BoardProps } from "./types.ts";

/** The game's own status line with the shared connection, sending, absence and turn overlays applied. */
export function useGameStatus(props: BoardProps, base: StatusLine, activeSeat: number | null): StatusLine {
  const online = usePresence();
  const { transition } = useConfirmedEvents(props.message);
  return overlayStatus(base, {
    me: props.message.seat,
    live: props.message.status === "ACTIVE",
    sending: props.sending ?? false,
    connected: props.connected ?? true,
    activeSeat,
    online,
    nameOf: props.nameOf,
    transition,
  });
}

/**
 * One persistent live region per board, with the turn pill and any confirm buttons beside it. The region is
 * always rendered so screen readers keep observing it; buttons stay outside it so they are not read out.
 */
export function GameStatus({
  line,
  turn,
  actions,
  headlineTestId = "game-status-text",
  headlineRef,
  headline,
  className,
}: {
  line: StatusLine;
  turn?: { message: BoardProps["message"]; activeSeat: number | null; nameOf(seat: number): string };
  actions?: ReactNode;
  headlineTestId?: string;
  headlineRef?: Ref<HTMLParagraphElement>;
  /** Replaces the headline text (Tavla keeps its own wording and shows overlays in the detail line). */
  headline?: string;
  className?: string;
}) {
  const t = useT().room.status;
  const turnFx = useFx("turn");
  const overlay =
    line.kind === "offline" || line.kind === "peerOffline"
      ? line.text
      : line.kind === "completed"
        ? t.turnCompletedShort
        : null;
  const detail = headline === undefined ? line.detail : overlay;
  return (
    <div
      data-testid="game-status"
      data-kind={line.kind}
      className={cn(
        "flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border bg-surface px-3 py-2",
        line.kind === "mine" || line.kind === "confirm" ? "border-accent" : "border-line",
        turnFx?.event.mine && "fx-ring",
        className,
      )}
    >
      {/* Each line is atomic on its own, so an unchanged detail is not read again when the headline changes. */}
      <div role="status" aria-live="polite" aria-atomic="false" className="min-w-0 flex-1 basis-48">
        <p
          ref={headlineRef}
          aria-atomic="true"
          tabIndex={-1}
          data-testid={headlineTestId}
          className={cn(
            "text-sm font-semibold",
            (line.kind === "offline" || line.kind === "peerOffline") && headline === undefined && "text-warning",
            line.kind === "completed" && headline === undefined && "text-success",
          )}
        >
          {headline ?? line.text}
        </p>
        {detail ? (
          <p aria-atomic="true" data-testid="game-status-detail" className="text-xs text-secondary">
            {detail}
          </p>
        ) : null}
      </div>
      {turn ? (
        <span className="text-xs text-muted">
          <TurnIndicator {...turn} announce={false} />
        </span>
      ) : null}
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
