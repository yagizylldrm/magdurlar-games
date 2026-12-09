import type { ReactNode } from "react";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";

/**
 * Board-first layout for a running game. The board takes the full width on phones and the main column on
 * desktop; secondary content (scores, players) sits below on phones and in a side column from lg up.
 */
export function GameStage({ board, aside, className }: { board: ReactNode; aside?: ReactNode; className?: string }) {
  const t = useT().room.seat;
  return (
    <div className={cn("grid gap-4 lg:items-start", aside ? "lg:grid-cols-[minmax(0,1fr)_18rem]" : "", className)}>
      <div className="min-w-0">{board}</div>
      {aside ? (
        <aside aria-label={t.gameInfo} className="flex min-w-0 flex-col gap-3">
          {aside}
        </aside>
      ) : null}
    </div>
  );
}
