# Phase 6A — Retention and security proposal

Implemented part and its current state: `RETENTION-IMPLEMENTATION.md` (nothing is removed by default).

Status: **proposal for owner approval and legal review.** The periods below are engineering proposals derived from purpose. None is presented as a legal requirement unless the row says so, and the legally driven ones (Law 5651 traffic data, limitation periods) are open questions for counsel.

Principle: keep data only while its purpose needs it (KVKK Art. 4(2)(d); GDPR Art. 5(1)(e)); prefer deletion over anonymisation unless the anonymised data has a use; make every period a single config value so counsel's answer changes a number, not the design.

## 1. Retention schedule

| #   | Data                                                   | Purpose after creation                                 | Proposed retention                                                                                                                                                                                                                                                            | Mechanism                                                 | Status / dependency                |
| --- | ------------------------------------------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------- |
| R1  | Account (`user`, `account`)                            | Provide the service                                    | Until the user deletes it, or inactivity rule R2                                                                                                                                                                                                                              | Deletion flow (6C)                                        | Proposal                           |
| R2  | Inactive accounts                                      | None once abandoned                                    | Delete after **24 months** without a sign-in; no prior email notice is possible (no email), so show the rule in the Privacy Policy and Terms                                                                                                                                  | Daily job; `lastActiveAt` column                          | **Owner decision O-11**            |
| R3  | Active sessions                                        | Keep the user signed in                                | 30 days sliding (unchanged)                                                                                                                                                                                                                                                   | Better Auth                                               | Keep                               |
| R4  | Expired or revoked sessions                            | None                                                   | Delete within **24 h** of expiry                                                                                                                                                                                                                                              | Daily job `DELETE FROM session WHERE "expiresAt" < now()` | Proposal                           |
| R5  | Session IP and user agent                              | Shown to the user in the session list; security review | Same as the session row; **or do not store** (owner decision O-12). If kept, store the IP truncated (/24, /48) unless counsel needs full IPs.                                                                                                                                 | Config                                                    | Owner decision                     |
| R6  | Redis rate-limit keys                                  | Abuse prevention                                       | Existing TTLs (1–15 min). Consider disabling AOF (`appendonly no`): nothing in Redis needs to survive a restart since D11                                                                                                                                                     | `compose.yaml`                                            | Proposal                           |
| R7  | Room membership                                        | Seat holding                                           | Unchanged (deleted on leave/close)                                                                                                                                                                                                                                            | Existing                                                  | Keep                               |
| R8  | Closed rooms                                           | `room:closure` answer shortly after close              | Delete **7 days** after `closedAt`                                                                                                                                                                                                                                            | Daily job; cascades to games unless R9 keeps them         | Proposal                           |
| R9  | Completed/aborted games (`game_session`, `game_event`) | Reconnect to last result; disputes; bug investigation  | Delete **30 days** after `endedAt`. A future feature (match history, ratings) needs its own review                                                                                                                                                                            | Daily job                                                 | **Owner decision O-13**            |
| R10 | Active games                                           | Play                                                   | Until end, abort or idle close (unchanged)                                                                                                                                                                                                                                    | Existing                                                  | Keep                               |
| R11 | API and nginx logs                                     | Operations, security, abuse                            | **14 days** rotated by default. If counsel confirms Law 5651 hosting-provider traffic-data retention applies, keep the required minimal fields (IP, time, URL, method, result) for the regulated period in a separate, access-restricted, append-only store, and nothing else | Docker `logging:` options + log shipping/archive decision | **Blocked on L-8**                 |
| R12 | Backups                                                | Disaster recovery                                      | Daily for 7 days, weekly for 4 weeks (max ~35 days)                                                                                                                                                                                                                           | Backup tool policy                                        | Proposal; owner to confirm tooling |
| R13 | Deletion tombstones                                    | Re-apply deletions after a restore                     | Longest backup retention + 30 days (≈ 65 days), then delete                                                                                                                                                                                                                   | `account_deletion` table                                  | Proposal                           |
| R14 | Privacy request records (DSR log)                      | Accountability, proof of response                      | **2 years** after closing the request (proposal; counsel to set against limitation periods)                                                                                                                                                                                   | DSR table or ticket log                                   | Legal review L-14                  |
| R15 | Policy acceptance records                              | Proof of contract terms the user accepted              | Life of the account + limitation period counsel sets                                                                                                                                                                                                                          | `legal_acceptance` table                                  | Legal review L-14                  |
| R16 | Security incident records                              | Breach register (KVKK Art. 12, GDPR Art. 33(5))        | Counsel to set                                                                                                                                                                                                                                                                | Incident log                                              | Legal review                       |
| R17 | `localStorage` preferences                             | User setting                                           | Until the user clears it; "Reset preferences" control                                                                                                                                                                                                                         | Web                                                       | Proposal                           |

Legal retention exceptions to confirm (L-14): data needed for an ongoing legal claim or an authority request (litigation hold), Law 5651 traffic data, and any tax/accounting rules if the operator later becomes a company with revenue.

## 2. Account deletion and history

- On deletion the user's rows in `user`, `account`, `session`, `room_member` are deleted.
- In retained game records (R9 window) the user id is replaced by a **random per-deletion tombstone** (`deleted:<uuid>`) in `game_session.players[].userId` and `game_event.actorUserId`. Seat numbers stay, so other players' history and the duplicate-action constraint remain intact. No display name is stored in game rows (names are joined from `user` at read time, `apps/api/src/lobby/room-service.ts:67`), so nothing else needs rewriting.
- Rooms the user owns: closed rooms get `ownerId = NULL`; open rooms transfer ownership exactly as the existing leave path does (`room-service.ts:446-447`).
- Details and edge cases: MASTER-PLAN §5.

## 3. Deleted accounts after a backup restore

1. Every deletion writes a tombstone `{ userIdHash (HMAC-SHA-256 with a server key), deletedAt }` to `account_deletion`. The hash lets the restore script match users without the table being a list of deleted ids in clear.
2. The tombstone table is **not** restored from the backup; it is exported separately (or the restore script reads the current table before restoring).
3. After any restore, a script re-applies every tombstone newer than the backup: delete those users with the same code path as live deletion, then verify the counts.
4. The restore runbook makes step 3 mandatory before the service is reopened.
5. Tombstones expire per R13.

## 4. Incident response (outline for 6F runbook)

1. **Detect and contain** (revoke sessions: `DELETE FROM session` forces everyone to sign in; rotate `BETTER_AUTH_SECRET`, database and Redis passwords; close the tunnel if needed).
2. **Assess** within 24 h: data involved, people affected, countries, likely consequences.
3. **Notify** (decision record either way):
   - KVKK Board: as soon as possible and **within 72 hours** of awareness (Board decision 2019/10), with the Board's notification form; data subjects as soon as possible.
   - If GDPR applies: each competent EU supervisory authority within 72 h unless unlikely to result in risk (Art. 33); data subjects without undue delay if high risk (Art. 34). Route via the EU representative if one is appointed (L-9).
   - UK ICO within 72 h if UK GDPR applies.
4. **Communicate** in-app (banner) since users have no email.
5. **Record** every incident, including ones not notified (KVKK Art. 12; GDPR Art. 33(5)).
6. **Review** and fix the root cause.

Contacts, the notification forms, and who decides are owner inputs (O-1, O-2, O-15).

## 5. Backups

- Encrypt every dump before it leaves the database container (e.g. `pg_dump | age -r <recipient>` or the backup tool's client-side encryption); keys held offline by the owner, never on the backup target.
- No plaintext `*.sql` files on the host after a backup run; the Phase 5 `backup-phase4.sql` file should be deleted or encrypted (owner action, read-only check first).
- Session tokens in backups: after a restore, delete all sessions (users sign in again). Hashing tokens at rest (§6) removes most of the risk.
- Retention R12; restore test quarterly with the tombstone replay (§3).

## 6. Security controls

| Control                                                                                                           | Why                                              | Phase         |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------- |
| Store session tokens hashed (or confirm Better Auth 1.7.29 options for it)                                        | A dump or backup must not allow account takeover | 6B            |
| Docker log rotation (`max-size`, `max-file`) for every service                                                    | Bound log retention (R11)                        | 6B            |
| Truncate or drop IPs in app logs (pino serializer); keep full IP only where 5651 needs it                         | Minimisation                                     | 6B            |
| Strip `/oda/<code>` from access logs (nginx `map` to a placeholder) or move the code to the fragment              | Room codes are access tokens                     | 6B            |
| Reauthentication (password) for export, deletion, session revocation of others                                    | Protect against a stolen cookie                  | 6C            |
| Rate limits on new privacy routes; per-user `KeyedQueue` serialization                                            | Abuse and races                                  | 6C            |
| Admin access: named accounts, SSH keys only, MFA on Cloudflare and hosting accounts, access list in a private doc | Accountability (KVKK Art. 12, GDPR Art. 32)      | 6F            |
| No production data in development, CI or screenshots                                                              | Already the practice; write it down              | 6F            |
| Encrypted disk on the production host (owner to confirm)                                                          | Physical theft of "Nitro"                        | 6F            |
| Database least privilege: app role without `DROP`/superuser; separate migration role                              | Limit blast radius                               | 6F (optional) |

## 7. Data minimisation decisions to take

| Item                        | Options                     | Recommendation                                      |
| --------------------------- | --------------------------- | --------------------------------------------------- |
| Session IP/UA (O-12)        | keep full / truncate / drop | Keep UA (device label in session list), truncate IP |
| Placeholder email           | keep / drop                 | Keep (Better Auth requires it); never expose        |
| Display name                | free text / restricted      | Keep; add "no real name needed" hint                |
| Redis AOF                   | on / off                    | Off                                                 |
| `game_event` after game end | keep / purge with game      | Purge with game (R9)                                |
