import type { RoomMemberView } from "@magdurlar/shared";
import { useEffect, useState } from "react";

/** `offset` is server time minus browser time, taken when the snapshot arrived. */
export function secondsLeft(deadline: number, offset: number, browserNow: number): number {
  return Math.max(0, Math.ceil((deadline - (browserNow + offset)) / 1000));
}

export function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Offline members the server is still holding a seat for. Empty with an older API, which sends no deadlines. */
export function offlineWaits(members: readonly RoomMemberView[]): { userId: string; name: string; deadline: number }[] {
  return members.flatMap((m) =>
    !m.online && typeof m.reconnectDeadline === "number"
      ? [{ userId: m.userId, name: m.displayName, deadline: m.reconnectDeadline }]
      : [],
  );
}

/** The browser clock, re-read every second while `active`. Display only: the server decides the expiry. */
export function useTicking(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}
