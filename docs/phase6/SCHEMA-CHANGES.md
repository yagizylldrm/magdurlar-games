# Phase 6B — Schema changes

> **Phase 6D addition.** Migration `20261209120000_legal_acceptance`: one new table `legal_acceptance` (`id`, `userId` → `user` ON DELETE CASCADE, `termsVersion`, `adultDeclared`, `privacyNoticeVersion`, `kvkkNoticeVersion`, `locale`, `context`, `acceptedAt` default now, unique (`userId`, `termsVersion`)). Purely additive; the previous release runs on the result. No existing table changes. See `POLICY-VERSIONING.md`.

Migration `packages/database/prisma/migrations/20261208120000_privacy_lifecycle/migration.sql`. Generated with `prisma migrate diff`, then reviewed. Added by hand: an explicit transaction with a 10 s lock timeout, the check constraint, and the `legal_hold_lock` trigger (neither the check nor the trigger appears in `schema.prisma`).

## What changes

| Object                             | Change                                                                                                                                             | Reason                                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `room.ownerId`                     | `NOT NULL` dropped; foreign key `ON DELETE SET NULL` (was `CASCADE`)                                                                               | Deleting an account must not delete rooms and the games under them                        |
| `room` check `room_open_has_owner` | New: `status = 'CLOSED' OR "ownerId" IS NOT NULL`                                                                                                  | An open room always has an owner                                                          |
| `game_session.roomId`              | `ON DELETE RESTRICT` (was `CASCADE`)                                                                                                               | A room with history cannot be deleted by accident                                         |
| `room_member.userId`               | `ON DELETE RESTRICT` (was `CASCADE`)                                                                                                               | An account cannot be removed while seated; the leave rules must run first                 |
| `user.lastActiveAt`                | New, `NOT NULL DEFAULT now()`                                                                                                                      | Inactivity measure. Existing accounts start at the migration time, so none looks inactive |
| `account_deletion`                 | New table: `userIdHmac`, `deletedAt`                                                                                                               | Re-applying deletions after a restore                                                     |
| `legal_hold`                       | New table: subject type and id, reference, created, released                                                                                       | Blocks retention and erasure for held data                                                |
| Indexes                            | `session.expiresAt`, `user.lastActiveAt`, `room(status, closedAt)`, `room.ownerId`, `game_session(status, endedAt)`, GIN on `game_session.players` | Retention and erasure queries                                                             |

No column or row is dropped or rewritten. `session` and `account` still cascade from `user`; `game_event` still cascades from `game_session`; `room_member` still cascades from `room`.

## Where identity is stored

| Place                                                 | Content                                             | On account erasure                                                                             |
| ----------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `user`, `account`, `session`                          | Names, password hash, session token, IP, user agent | Deleted                                                                                        |
| `room.ownerId`, `room.name`                           | Owner id, owner-written name                        | Open room: ownership passes by the leave rules. Closed owned room: owner cleared, name emptied |
| `room_member`                                         | Seat                                                | Removed by the ordinary leave                                                                  |
| `game_session.players`                                | `{seat, userId, roomSeat}`                          | `userId` replaced by `deleted:<random>`, different in every game                               |
| `game_event.actorUserId`, `game_started` payload      | User ids                                            | Same replacement                                                                               |
| `game_session.state`, `outcome`, other event payloads | Seat numbers only                                   | Unchanged                                                                                      |

## Retained history is pseudonymised, not anonymous

Remaining ways a retained game can point at a person: other players remember who sat where; creation and move times; room names written by the deleted user on rooms that passed to somebody else (and, until retention scrubs them, names on closed rooms owned by others); legal holds that name the id; the old id still in the memory of other players' open tabs and in whatever they already received; application, nginx and database logs; database dumps and backups made before the erasure. Do not describe the result as anonymised.

The ledger holds `HMAC-SHA256(DELETION_LEDGER_KEY, userId)` and a date. Whoever holds the key and a candidate id can test membership, so it is personal data in pseudonymous form. Entries should expire once no backup older than the deletion exists; that period depends on backup retention, which is undecided, so nothing removes entries yet.

## Design choice and alternatives

| Option                                                                                                          | Verdict                                                                                                 |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Nullable owner, restrictive history foreign keys, per-game random stand-ins written by one explicit transaction | **Chosen.** Small additive migration; the previous release still runs on the result                     |
| Participant table with a nullable user relation                                                                 | Rejected for now: needs backfill and dual writes, and rows written by a rolled-back release would drift |
| One shared "deleted user" account                                                                               | Rejected: an authenticatable row, and it would link every deleted person's games together               |
| Keep `CASCADE` and copy history before deleting                                                                 | Rejected: one missed path destroys other players' history                                               |

## Erasure boundaries (internal, no route)

`apps/api/src/privacy/account-lifecycle.ts`. One transaction: lock the room the user sits in, then the user row; refuse under a legal hold; run the ordinary leave (a running game is aborted, ownership passes or the room closes); detach history; write the ledger; delete the user (sessions and credentials cascade). After commit, sockets are closed and the room is told. It runs in the same per-user queue as lobby commands and refuses to run without `DELETION_LEDGER_KEY`.

Phase 6C must add before exposing it: reauthentication, confirmation, rate limit, the held-account response, and a refresh of finished-game screens already open for other players (the web app shows a stand-in it receives as "Ayrılan oyuncu", but nothing pushes the change).

## Export contract (no endpoint)

`packages/shared/src/privacy.ts` (`AccountExportSchema`) is a strict allowlist: profile, sessions without tokens, rooms owned, and per game the requester's own seat and own result. Raw state, events, other players, password hash and the placeholder email are absent. The user's own moves are also absent; adding them needs a per-game review of event payloads, because they can reveal hidden cards or tiles.
