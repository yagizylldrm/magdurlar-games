import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import { cn } from "@/lib/cn.ts";
import { rankScores, readiness } from "@/lib/game-ui.ts";
import { ProgressMeter } from "./score-panel.tsx";

/** Result of a finished or aborted game, with the rematch gate (everyone must be ready again). */
export function GameResult({
  message,
  nameOf,
  room,
}: {
  message: GameStateMessage;
  nameOf: (seat: number) => string;
  room: Pick<RoomSnapshot, "members">;
}) {
  const aborted = message.status === "ABORTED";
  const winners = message.outcome?.winnerSeats ?? [];
  const ranked = rankScores(message.outcome?.scores ?? {}, winners, {
    lowerWins: message.gameId === "okey-101",
    teams: message.outcome?.teamScores !== undefined,
  });
  const { ready, total } = readiness(room);
  return (
    <section aria-labelledby="oyun-sonucu" data-testid="game-result" className="rounded-lg bg-surface p-5">
      <h2 id="oyun-sonucu" className="text-lg">
        {aborted ? "Oyun yarıda kaldı" : "Oyun bitti"}
      </h2>
      {aborted ? (
        <p className="mt-2 text-secondary">Bir oyuncu ayrıldığı için oyun sona erdi.</p>
      ) : (
        <>
          <p className="mt-2 text-secondary">
            Kazanan: <strong className="text-accent">{winners.map(nameOf).join(", ") || "berabere"}</strong>
          </p>
          {ranked.length > 0 ? (
            <ol className="mt-3 flex flex-col gap-1 text-sm">
              {ranked.map((row) => (
                <li
                  key={row.seat}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-md px-3 py-1.5",
                    row.winner ? "bg-table text-fg" : "text-secondary",
                  )}
                >
                  <span className="min-w-0 truncate">
                    {row.rank !== null ? <span className="tabular-nums text-muted">{row.rank}. </span> : null}
                    {nameOf(row.seat)}
                    {row.winner ? <span className="ml-2 text-accent">kazanan</span> : null}
                  </span>
                  <span className="font-semibold tabular-nums">{row.score}</span>
                </li>
              ))}
            </ol>
          ) : null}
        </>
      )}
      <p className="mt-3 text-sm text-muted">Yeni bir el için herkes yeniden hazır olmalı.</p>
      {total > 1 ? <ProgressMeter className="mt-2 max-w-xs" label="Hazır olanlar" value={ready} max={total} /> : null}
    </section>
  );
}
