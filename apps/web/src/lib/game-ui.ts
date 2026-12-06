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
  /** 1-based; equal scores share a rank. */
  rank: number;
}

/** Scores highest first (seat order breaks ties); winners are flagged by the server's winner seats, never guessed from scores. */
export function rankScores(scores: Record<number, number>, winners: readonly number[]): RankedScore[] {
  const rows = Object.entries(scores)
    .map(([seat, score]) => ({ seat: Number(seat), score }))
    .sort((a, b) => b.score - a.score || a.seat - b.seat);
  let rank = 0;
  let last: number | null = null;
  return rows.map((row, index) => {
    if (row.score !== last) {
      rank = index + 1;
      last = row.score;
    }
    return { ...row, winner: winners.includes(row.seat), rank };
  });
}

/** Members who are ready, and how many sit at the table: the rematch gate. */
export function readiness(room: Pick<RoomSnapshot, "members">): { ready: number; total: number } {
  return { ready: room.members.filter((m) => m.ready).length, total: room.members.length };
}
