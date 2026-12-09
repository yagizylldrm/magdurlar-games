import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";
import type { ReactNode } from "react";
import { type Messages, msg, useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { rankScores, readiness } from "@/lib/game-ui.ts";
import { useFx } from "./feedback.tsx";
import { ProgressMeter } from "./score-panel.tsx";

/** The verdict from the viewer's seat. winnerSeats is the only source of truth for who won. */
export function verdict(
  message: Pick<GameStateMessage, "seat" | "outcome" | "status">,
  t: Messages["room"]["result"] = msg().room.result,
): {
  text: string;
  tone: "win" | "loss" | "neutral";
} {
  if (message.status === "ABORTED") return { text: t.aborted, tone: "neutral" };
  const winners = message.outcome?.winnerSeats ?? [];
  const seats = Object.keys(message.outcome?.scores ?? {}).length;
  if (winners.length === 0 || (seats > 0 && winners.length === seats)) return { text: t.draw, tone: "neutral" };
  const team = message.outcome?.teamScores !== undefined;
  if (message.seat === null) return { text: team ? t.teamDecided : t.over, tone: "neutral" };
  if (winners.includes(message.seat)) return { text: team ? t.teamWon : t.won, tone: "win" };
  return { text: team ? t.teamLost : t.lost, tone: "loss" };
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
  const t = useT().room.result;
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
  const v = verdict(message, t);
  const end = useFx("end");
  const reasonKey = message.outcome?.reason;
  const reason =
    reasonKey && Object.hasOwn(t.reasons, reasonKey) ? t.reasons[reasonKey as keyof typeof t.reasons] : undefined;
  return (
    <section
      aria-labelledby="oyun-sonucu"
      data-testid="game-result"
      data-verdict={v.tone}
      className="fx-rise flex flex-col gap-3 rounded-lg bg-surface p-4 sm:p-5"
    >
      <div>
        <h2 id="oyun-sonucu" className="text-lg">
          {aborted ? t.aborted : t.finished}
        </h2>
        {aborted ? (
          <p className="mt-1 text-secondary">{t.abortedDetail}</p>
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
                  {t.winner} <strong className="text-accent">{winners.map(nameOf).join(", ")}</strong>
                </>
              ) : (
                t.noWinner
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
              {teamTotals.map(([team, total]) => t.teamTotal(Number(team) + 1, total)).join(" · ")}
              {penalty ? t.lowestWins : ""}
            </p>
          ) : null}
          <p className="mb-1 text-xs text-muted">
            {penalty ? (teamTotals.length > 0 ? t.individualPenalty : t.penalty) : t.scores}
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
                  {row.winner ? <span className="shrink-0 text-accent">{t.winnerTag}</span> : null}
                </span>
                <span className="font-semibold tabular-nums">{row.score}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <p className="text-sm text-muted">{t.rematchNote}</p>
        {total > 1 ? <ProgressMeter className="max-w-xs" label={t.readyMeter} value={ready} max={total} /> : null}
        {children}
      </div>
    </section>
  );
}
