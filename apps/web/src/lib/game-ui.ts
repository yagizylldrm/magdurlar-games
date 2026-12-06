import type { RoomSnapshot } from "@magdurlar/shared";

/** 0..100, safe for a zero or negative maximum. */
export function progressPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.round(Math.min(1, Math.max(0, value / max)) * 100);
}

export interface RankedScore {
  seat: number;
  score: number;
  winner: boolean;
  /** 1-based; equal scores share a rank. Null for team games. */
  rank: number | null;
}

/**
 * Rows for the result list. The server's winner seats come first (never guessed from scores); the rest follow by
 * score, best first. Most games count points up; 101 Okey counts penalty points, so there the lowest score is best.
 * Team games get no rank numbers: their standing is the team total, which the winner flags already carry.
 */
export function rankScores(
  scores: Record<number, number>,
  winners: readonly number[],
  options: { lowerWins?: boolean; teams?: boolean } = {},
): RankedScore[] {
  const dir = options.lowerWins ? 1 : -1;
  const rows = Object.entries(scores)
    .map(([seat, score]) => ({ seat: Number(seat), score, winner: winners.includes(Number(seat)) }))
    .sort((a, b) => Number(b.winner) - Number(a.winner) || dir * (a.score - b.score) || a.seat - b.seat);
  let rank = 0;
  let last: number | null = null;
  return rows.map((row, index) => {
    if (row.score !== last) {
      rank = index + 1;
      last = row.score;
    }
    return { ...row, rank: options.teams ? null : rank };
  });
}

/** Members who are ready, and how many sit at the table: the rematch gate. */
export function readiness(room: Pick<RoomSnapshot, "members">): { ready: number; total: number } {
  return { ready: room.members.filter((m) => m.ready).length, total: room.members.length };
}
