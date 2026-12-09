/**
 * The one place retention periods are defined. Periods marked `approved` are owner product decisions, still
 * subject to legal review; `proposed` ones are engineering defaults. None is a statutory requirement.
 */
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Policies that can remove data when explicitly listed in RETENTION_EXECUTE_POLICIES. */
export const EXECUTABLE_POLICIES = ["expired_sessions", "closed_rooms", "game_events", "game_history"] as const;
/** Counted only: no code path removes these yet. */
export const REPORT_ONLY_POLICIES = ["inactive_accounts"] as const;

export type ExecutablePolicy = (typeof EXECUTABLE_POLICIES)[number];
export type PolicyId = ExecutablePolicy | (typeof REPORT_ONLY_POLICIES)[number];
export const ALL_POLICIES: readonly PolicyId[] = [...EXECUTABLE_POLICIES, ...REPORT_ONLY_POLICIES];

/** Calendar months back in UTC, clamped to the target month's last day (31 March - 1 month = 28/29 February). */
export function monthsBefore(now: Date, months: number): Date {
  const result = new Date(now.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/** A row is eligible when its reference timestamp is strictly older than this. */
export const CUTOFFS: Record<PolicyId, (now: Date) => Date> = {
  // proposed: removed within 24 h of expiry (1 h margin for clock differences, hourly runs).
  expired_sessions: (now) => new Date(now.getTime() - HOUR),
  // proposed: operational room data, 24 h after closing.
  closed_rooms: (now) => new Date(now.getTime() - DAY),
  // proposed: raw events, 7 days after the game ended.
  game_events: (now) => new Date(now.getTime() - 7 * DAY),
  // approved: finished game history, 12 months.
  game_history: (now) => monthsBefore(now, 12),
  // approved: inactive accounts, 24 months.
  inactive_accounts: (now) => monthsBefore(now, 24),
};
