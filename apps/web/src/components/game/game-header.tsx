import type { GameListItem, RoomSnapshot } from "@magdurlar/shared";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { inputClass } from "@/components/ui/field.tsx";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { gameName } from "@/lib/games.ts";
import { SoundToggle } from "./feedback.tsx";

/** Room code with a copy-invite button; falls back to a selectable field when the clipboard is blocked. */
export function InviteCode({ code, compact = false }: { code: string; compact?: boolean }) {
  const t = useT().room.invite;
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const inviteUrl = `${window.location.origin}/oda/${code}`;
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopy("copied");
      window.setTimeout(() => setCopy("idle"), 2_000);
    } catch {
      setCopy("failed");
    }
  };
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <div className="text-right">
          <p className={compact ? "sr-only" : "text-xs text-muted"}>{t.code}</p>
          <p
            className={cn("tabular-nums tracking-[0.2em] text-accent", compact ? "text-base" : "text-lg sm:text-xl")}
            data-testid="room-code"
          >
            {code}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={onCopy} aria-label={t.copy}>
          {copy === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span className="max-sm:sr-only">{copy === "copied" ? t.copied : t.copy}</span>
        </Button>
      </div>
      {copy === "failed" ? (
        <div role="alert" className="flex basis-full flex-col gap-1.5 text-sm text-secondary">
          <span>{t.failed}</span>
          <input
            readOnly
            aria-label={t.link}
            value={inviteUrl}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(inputClass, "tabular-nums text-sm")}
          />
        </div>
      ) : null}
    </>
  );
}

/**
 * One slim line above a running board: what is being played and where. The board gets everything below it,
 * so the header never wraps onto a second row and never grows with the room name.
 */
export function GameHeader({
  room,
  game,
  status,
}: {
  room: Pick<RoomSnapshot, "name" | "code">;
  game: GameListItem | undefined;
  /** Short live status (turn, phase), shown under the title. */
  status?: React.ReactNode;
}) {
  const m = useT();
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1" data-testid="game-header">
      <div className="min-w-0">
        <h1 className="truncate text-lg sm:text-xl" title={room.name}>
          {room.name}
        </h1>
        <p className="truncate text-xs text-muted">{game ? gameName(m, game) : m.room.game}</p>
      </div>
      {status ? <div className="text-sm text-secondary">{status}</div> : null}
      <div className="flex items-center gap-1">
        <SoundToggle />
        <InviteCode code={room.code} compact />
      </div>
    </header>
  );
}
