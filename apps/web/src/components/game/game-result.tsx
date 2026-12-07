import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn.ts";
import { rankScores, readiness } from "@/lib/game-ui.ts";
import { useFx } from "./feedback.tsx";
import { ProgressMeter } from "./score-panel.tsx";

/** Why a game ended, in words; unknown reasons say nothing rather than guess. */
const REASON: Record<string, string> = {
  resign: "Rakip teslim oldu.",
  checkmate: "Şah mat.",
  stalemate: "Pat: oyun berabere bitti.",
  agreement: "Oyuncular beraberlik üzerinde anlaştı.",
  repetition: "Aynı konum üç kez tekrarlandı.",
  fifty: "50 hamlede alım ya da piyon hamlesi olmadı.",
  material: "İki tarafta da mat için yeterli taş yok.",
  noPieces: "Rakibin taşı kalmadı.",
  noMoves: "Rakibin yapabileceği hamle kalmadı.",
  kingVsKing: "İki tarafta da yalnızca şah kaldı.",
  quietMoves: "Uzun süre alım ya da ilerleme olmadı.",
  match: "Maç tamamlandı.",
};

/** The verdict from the viewer's seat. winnerSeats is the only source of truth for who won. */
export function verdict(message: Pick<GameStateMessage, "seat" | "outcome" | "status">): {
  text: string;
  tone: "win" | "loss" | "neutral";
} {
  if (message.status === "ABORTED") return { text: "Oyun yarıda kaldı", tone: "neutral" };
  const winners = message.outcome?.winnerSeats ?? [];
  const seats = Object.keys(message.outcome?.scores ?? {}).length;
  if (winners.length === 0 || (seats > 0 && winners.length === seats)) return { text: "Berabere", tone: "neutral" };
  const team = message.outcome?.teamScores !== undefined;
  if (message.seat === null) return { text: team ? "Kazanan takım belli oldu" : "Oyun sona erdi", tone: "neutral" };
  if (winners.includes(message.seat)) return { text: team ? "Takımınız kazandı" : "Kazandın", tone: "win" };
  return { text: team ? "Rakip takım kazandı" : "Kaybettin", tone: "loss" };
}

/**
 * Result of a finished or aborted game and the way to a rematch, in one block: verdict, winners, scores,
 * readiness and (as children) the ready/start controls. Penalty games (101 Okey) say so in the score label.
 */
export function GameResult({
  message,
  nameOf,
  room,
  children,
}: {
  message: GameStateMessage;
  nameOf: (seat: number) => string;
  room: Pick<RoomSnapshot, "members">;
  /** The rematch controls. */
  children?: ReactNode;
}) {
  const aborted = message.status === "ABORTED";
  const winners = message.outcome?.winnerSeats ?? [];
  const scores = message.outcome?.scores ?? {};
  const penalty = message.gameId === "okey-101";
  const ranked = rankScores(scores, winners, {
    lowerWins: penalty,
    teams: message.outcome?.teamScores !== undefined,
  });
  const hasScores = ranked.some((row) => row.score !== 0);
  // Team games are decided on the team totals the server reports, not on the individual rows below them.
  const teamTotals = Object.entries(message.outcome?.teamScores ?? {}).sort(([a], [b]) => Number(a) - Number(b));
  const { ready, total } = readiness(room);
  const v = verdict(message);
  const end = useFx("end");
  const reason = message.outcome?.reason ? REASON[message.outcome.reason] : undefined;
  return (
    <section
      aria-labelledby="oyun-sonucu"
      data-testid="game-result"
      data-verdict={v.tone}
      className="fx-rise flex flex-col gap-3 rounded-lg bg-surface p-4 sm:p-5"
    >
      <div>
        <h2 id="oyun-sonucu" className="text-lg">
          {aborted ? "Oyun yarıda kaldı" : "Oyun bitti"}
        </h2>
        {aborted ? (
          <p className="mt-1 text-secondary">Bir oyuncu ayrıldığı için oyun sona erdi.</p>
        ) : (
          <>
            <p
              className={cn(
                "mt-1 text-xl font-semibold",
                v.tone === "win" ? "text-success" : "text-fg",
                end && v.tone === "win" && "fx-celebrate",
              )}
            >
              {v.text}
            </p>
            <p className="text-secondary">
              {winners.length > 0 ? (
                <>
                  Kazanan: <strong className="text-accent">{winners.map(nameOf).join(", ")}</strong>
                </>
              ) : (
                "Kazanan yok."
              )}
              {reason ? <span className="block text-muted">{reason}</span> : null}
            </p>
          </>
        )}
      </div>
      {!aborted && hasScores ? (
        <div>
          {teamTotals.length > 0 ? (
            <p className="mb-2 text-sm font-medium tabular-nums text-fg" data-testid="team-totals">
              {teamTotals.map(([team, total]) => `Takım ${Number(team) + 1}: ${total}`).join(" · ")}
              {penalty ? " (en düşük kazanır)" : ""}
            </p>
          ) : null}
          <p className="mb-1 text-xs text-muted">
            {penalty
              ? teamTotals.length > 0
                ? "Bireysel ceza puanları"
                : "Ceza puanları (en düşük kazanır)"
              : "Puanlar"}
          </p>
          <ol className="flex flex-col gap-1 text-sm">
            {ranked.map((row) => (
              <li
                key={row.seat}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-md px-3 py-1.5",
                  row.winner ? "bg-table text-fg" : "text-secondary",
                )}
              >
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="min-w-0 truncate" title={nameOf(row.seat)}>
                    {row.rank !== null ? <span className="tabular-nums text-muted">{row.rank}. </span> : null}
                    {nameOf(row.seat)}
                  </span>
                  {row.winner ? <span className="shrink-0 text-accent">kazanan</span> : null}
                </span>
                <span className="font-semibold tabular-nums">{row.score}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <p className="text-sm text-muted">Yeni bir el için herkes yeniden hazır olmalı.</p>
        {total > 1 ? <ProgressMeter className="max-w-xs" label="Hazır olanlar" value={ready} max={total} /> : null}
        {children}
      </div>
    </section>
  );
}
