import type { RoomSnapshot } from "@magdurlar/shared";
import { useMemo } from "react";
import { Notice } from "@/components/ui/notice.tsx";
import { useT } from "@/i18n/index.ts";
import { formatCountdown, offlineWaits, secondsLeft, useTicking } from "@/lib/countdown.ts";

/** One line per disconnected player with the time left before the server gives up on them. */
export function ReconnectNotice({ room }: { room: RoomSnapshot }) {
  const t = useT().room.reconnect;
  const waits = offlineWaits(room.members);
  const offset = useMemo(() => (room.serverNow === undefined ? 0 : room.serverNow - Date.now()), [room.serverNow]);
  const now = useTicking(waits.length > 0);
  if (waits.length === 0) return null;
  return (
    <Notice>
      <ul data-testid="reconnect-notice" className="flex flex-col gap-1">
        {waits.map((w) => (
          <li key={w.userId} className="flex flex-wrap items-baseline gap-x-2">
            <span>
              <strong className="text-fg">{w.name}</strong>: {t.lost}
            </span>
            {/* The digits change every second; they are not announced. */}
            <span aria-hidden="true" className="font-semibold tabular-nums text-fg" data-testid="reconnect-countdown">
              {formatCountdown(secondsLeft(w.deadline, offset, now))}
            </span>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
