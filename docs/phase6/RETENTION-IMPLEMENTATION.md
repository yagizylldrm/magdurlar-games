# Phase 6B — Retention implementation

Nothing is removed by default. `RETENTION_MODE=dry-run` counts and logs; removal needs both `RETENTION_MODE=execute` and the policy named in `RETENTION_EXECUTE_POLICIES`. No period here is a legal conclusion.

## Policies (`apps/api/src/retention/policies.ts`)

| Policy              | Eligible when                                                      | Effect                                                                                    | Status of the period                        | State in this release                |
| ------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------ |
| `expired_sessions`  | Expired more than 1 h ago                                          | Row deleted                                                                               | Proposed (within 24 h of expiry)            | Dry-run; can be enabled              |
| `closed_rooms`      | Closed more than 24 h ago, no members                              | Room without games deleted; room with games keeps its row, name, owner and config cleared | Proposed                                    | Dry-run; can be enabled              |
| `game_events`       | Game ended more than 7 days ago, not active                        | Its events deleted                                                                        | Proposed; check L-6 and dispute needs first | Dry-run; can be enabled              |
| `game_history`      | Game ended more than 12 months ago, room closed                    | Game and events deleted                                                                   | Owner decision, legal review open           | Dry-run; can be enabled              |
| `inactive_accounts` | No authenticated activity for 24 months, no valid session, no seat | Counted only                                                                              | Owner decision, legal review open           | **Cannot be executed**: no code path |

Every query also excludes data under an unreleased legal hold. Active games, open rooms, unexpired sessions and Tavla drafts (part of an active game's state) never match.

Not covered by this job: Redis keys (each already has a purpose TTL; see RETENTION-PROPOSAL), application and nginx logs, backups, and expiry of the deletion ledger.

## Runs

- Inside the API: first run 60 s after start, then every `RETENTION_INTERVAL_MIN` (default 60).
- By hand: `bun apps/api/src/retention/cli.ts` (dry-run) or `--execute <policies>`.
- Counting happens in a read-only transaction. Each removal batch (200 rows, at most 50 per run) is one transaction holding a Postgres advisory lock, so instances cannot remove at the same time; a run that cannot take the lock reports `skipped`. Interrupted runs resume. The log line holds policy names, cutoffs and counts only.

## Activity

`user.lastActiveAt` changes on sign-in, authenticated HTTP requests, a signed-in socket connection and socket events; not on heartbeats or anonymous visits. At most one write per user per day. Existing accounts start at the migration time, so nobody can become a candidate earlier than 24 months after the upgrade.

Before inactive accounts may ever be deleted: the Phase 6C erasure flow, a notice strategy approved by the owner (there is no email to notify), and legal review.

## Legal holds

Insert a row in `legal_hold` with subject type `USER`, `ROOM` or `GAME_SESSION`; set `releasedAt` to lift it. There is no interface; the operator uses SQL. Who may do this is undecided.

## Before enabling anything

1. Owner approves the policy and its period in writing.
2. Resolve L-6 (traffic records) and L-8 where the policy touches them.
3. Take and verify a backup; read at least one dry-run report from production.
4. Enable one policy at a time, cheapest first (`expired_sessions`).
