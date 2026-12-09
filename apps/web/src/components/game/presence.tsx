import { createContext, type ReactNode, useContext } from "react";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";

/** Public presence of each game seat (online or not), from the room snapshot. Boards never see accounts or identities. */
const PresenceContext = createContext<(seat: number) => boolean>(() => true);

export function PresenceProvider({ online, children }: { online: (seat: number) => boolean; children: ReactNode }) {
  return <PresenceContext.Provider value={online}>{children}</PresenceContext.Provider>;
}

export function usePresence(): (seat: number) => boolean {
  return useContext(PresenceContext);
}

export function useSeatOnline(seat: number | undefined): boolean {
  const online = useContext(PresenceContext);
  return seat === undefined ? true : online(seat);
}

/** A small dot next to a name; an offline seat also says so in words. */
export function SeatPresence({ seat, className }: { seat: number | undefined; className?: string }) {
  const t = useT().room.seat;
  const online = useSeatOnline(seat);
  return online ? (
    <span className={cn("inline-flex items-center", className)} data-presence="online">
      <span aria-hidden="true" className="size-2 rounded-full bg-success" />
      <span className="sr-only">{t.online}</span>
    </span>
  ) : (
    <span
      className={cn("inline-flex items-center gap-1 text-xs font-medium text-danger", className)}
      data-presence="offline"
    >
      <span aria-hidden="true" className="size-2 rounded-full border border-danger" />
      {t.offline}
    </span>
  );
}
