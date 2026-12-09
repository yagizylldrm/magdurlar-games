# Phase 6 — Privacy, Compliance & Global Launch: master plan

Status: **Phase 6A checkpoint — planning only. Implemented since: 6B (lifecycle), 6C (Privacy Center), 6E (Turkish/English localisation, How to Play; see `I18N.md`), 6D (legal pages, versioning, registration declarations; see `LEGAL-PAGES.md` — the routes and the acceptance model in §3 and §4.7 were refined there: one `legal_acceptance` row per account and Terms version rather than per document).** Baseline: `main` at `dd47a9c` (Phase 5). No product code, schema, infrastructure, vendor setting or production system was changed. This plan is not legal advice; items that depend on counsel or the owner are marked and listed in `LEGAL-REVIEW-QUESTIONS.md`.

**Update 2026-12-08:** 6B is implemented on `feat/phase6-privacy-compliance` (not pushed or deployed). The findings below describe the Phase 5 baseline. What changed: `SCHEMA-CHANGES.md`, `RETENTION-IMPLEMENTATION.md`, `MIGRATION-RECOVERY.md`, `LOGGING-AND-BACKUPS.md`, `REGISTRATION-FREEZE.md`, `DECISIONS.md`. Where they differ from this plan, they describe the code.

Companion documents:

- `DATA-INVENTORY.md` — what is collected, where, for how long, who sees it.
- `COMPLIANCE-MATRIX.md` — KVKK, GDPR, ePrivacy, UK, COPPA, US states, 5651, DSA, OSA.
- `DATA-FLOWS.md` — topology, recipients, international transfers.
- `RETENTION-PROPOSAL.md` — retention schedule, backups, incident response, security controls.
- `LEGAL-REVIEW-QUESTIONS.md` — owner decisions (O-n) and counsel questions (L-n).

## 1. Findings that drive the plan

1. **No privacy notice, terms, cookie notice or contact channel exists**, and the controller's identity is not recorded anywhere (O-1, O-2). This blocks any public launch, domestic or international.
2. **No account deletion or export.** Rights under KVKK Art. 11 and GDPR Art. 15–20 cannot be met in-app.
3. **Deleting a user today would destroy other players' data**: `room.ownerId` and `game_session.roomId` cascade (`schema.prisma:104, 149`). Deletion needs a schema change first.
4. **Indefinite retention** of closed rooms, finished games (including full hidden state and draws), expired sessions and container logs.
5. **Session tokens, password hashes and IPs are in plaintext dumps**, and the only documented backup is a plaintext `pg_dump` on the host.
6. **Cloudflare is an unavoidable international processor** that sees passwords and private hands in transit; the KVKK Art. 9 safeguard for it is unresolved (L-6).
7. **Room codes (private-room access tokens) are written to access logs** via `/oda/<code>` URLs.
8. Good baseline: no email, no real names required, no analytics, no third-party scripts or fonts, strict CSP, httpOnly cookies, server-side projections. Phase 6 must keep all of that.

## 2. Global launch defaults (proposed, owner approval required)

| Default                                          | Assessment                                                                                                                                                                                                                                                                 | Recommendation                                                                |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Free-to-play                                     | Keeps consumer-sale, tax, payment-data and most US state thresholds out of scope.                                                                                                                                                                                          | Adopt                                                                         |
| No real-money wagering                           | Okey and Batak are often played for stakes in Türkiye; wagering would raise gambling-law issues everywhere. Terms must forbid arranging stakes through the service; no virtual currency.                                                                                   | Adopt; state it in the Terms                                                  |
| No advertising or tracking                       | Removes the consent banner, ePrivacy consent, "sale/sharing" under US laws, and children's ad restrictions.                                                                                                                                                                | Adopt                                                                         |
| No mandatory email or real name                  | Strong minimisation. Cost: no password reset and harder identity checks for privacy requests (L-18). Optional email later needs a separate review.                                                                                                                         | Adopt; document the trade-off                                                 |
| Minimal data collection                          | Already close. Remaining cuts: session IP/UA (O-12), log IPs, Redis AOF, game retention.                                                                                                                                                                                   | Adopt with RETENTION-PROPOSAL §7                                              |
| Turkish and English                              | English widens the audience and strengthens the GDPR/UK targeting argument (L-1). UI strings and server error messages are Turkish today (e.g. `apps/api/src/auth/routes.ts:59, 81`).                                                                                      | Adopt; ship legal readiness first                                             |
| Initial adult-only audience (18+)                | Simplest age position under COPPA, GDPR Art. 8 and the UK Children's code, **if** backed by a self-declaration, a documented "likely to be accessed by children" assessment and closure on actual knowledge. Not a shield on its own (ICO). Law 7578 risk tracked as L-10. | Adopt; avoid social features (chat, profiles, friends) until L-10 is answered |
| No new third-party dependencies unless justified | Legal pages, i18n, export and jobs can all be built with the current stack (React, Zod, Prisma, Fastify). A markdown renderer or i18n library is not needed.                                                                                                               | Adopt                                                                         |

## 3. Public legal pages: architecture

### 3.1 Documents

| Document                                  | Purpose                                                                                                         | Type              | User action                                                                                |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------ |
| Privacy Policy (TR + EN)                  | GDPR Art. 13–14 and general transparency                                                                        | Notice            | Linked at registration and in the footer; not "accepted"                                   |
| KVKK Aydınlatma Metni (TR; EN courtesy)   | KVKK Art. 10, Communiqué on Notice                                                                              | Notice            | Shown before registration as its own heading/text; not bundled with any consent (2026/347) |
| Terms of Service (TR + EN)                | Contract: rules, no wagering, age, termination, liability                                                       | Contract          | Accepted at registration with its own checkbox                                             |
| Cookie Policy (TR + EN)                   | Storage/access notice: session cookie, preferences, Cloudflare cookies                                          | Notice            | Linked; no banner while only exempt storage is used                                        |
| Community Guidelines (TR + EN)            | Name rules, behaviour, reporting                                                                                | Part of the Terms | Referenced by the Terms                                                                    |
| Privacy Contact and Data Subject Requests | How to exercise rights; in-app tools; manual channel; response times                                            | Notice + process  | Linked from Privacy Policy and Profile                                                     |
| Explicit consent text (açık rıza)         | **None planned.** Only if a future purpose needs consent; then a separate text and a separate, optional action. | —                 | —                                                                                          |

### 3.2 Versioning model

- A typed registry in `packages/shared/src/legal.ts`: per document `id`, `version` (ISO date), `effectiveAt`, `requiresAcceptance` (only `terms`), available locales, and a content hash. Shared because the API checks acceptance and the web renders the version.
- Content as structured TypeScript data (headings, paragraphs, lists, links) in `apps/web/src/legal/<locale>/<doc>/<version>.ts`, rendered as React text nodes. No markdown renderer, no `dangerouslySetInnerHTML`, CSP unchanged.
- Every published version stays reachable at a permanent URL; the base URL shows the current one with a version list and change summary.
- Proposed routes: Turkish `/yasal/gizlilik`, `/yasal/kvkk`, `/yasal/kosullar`, `/yasal/cerezler`, `/yasal/topluluk`, `/yasal/basvuru`; English `/en/legal/privacy`, `…/terms`, `…/cookies`, `…/community`, `…/requests`; versions at `…/<version>`. Public (no login).
- Placeholders for O-1/O-2 facts are a **build-time error in production builds** (e.g. a `LEGAL_PLACEHOLDER` marker the bundle check rejects), so a page with missing operator data cannot ship by accident.
- Turkish prevails if O-14 says so; each page states it.

### 3.3 Separation of notice, contract and consent

- Registration shows: link and summary of the Privacy Policy and the KVKK notice (read-only, no checkbox); a checkbox "I accept the Terms of Service" (required); a checkbox "I am 18 or older" (required, separate); nothing else.
- No consent is requested for processing needed to run the service. No pre-ticked boxes. No "I have read and consent" combinations.

## 4. Account privacy architecture

> **Implemented in 6C**, with differences: reauthentication is per request (no `reauthAt`), revocation needs no password, username change is self-service, the export omits individual moves. Current behaviour: PRIVACY-CENTER.md and DATA-EXPORT.md. §4.7 (acceptance) is not implemented.

All new routes follow the existing invariants: identity only from the session; strict Zod schemas; `Origin == PUBLIC_ORIGIN` on mutations; rate limits in Redis; Turkish/English error codes, not messages, as the contract.

### 4.1 Reauthentication

- `POST /api/me/reauth` with `{ password }` marks the current session as recently authenticated (new nullable `session.reauthAt` column, or an equivalent Better Auth "fresh session" mechanism — verify for 1.7.29 before choosing). Valid for 10 minutes.
- Required for: export, deletion, revoking other sessions. Rate-limited like password change (5 per 10 min per IP and per user).

### 4.2 Access and export

- `POST /api/me/export` (reauth required) returns `application/json` as a download, `Cache-Control: no-store`.
- Contents (schema-versioned): profile (`id`, `username`, `displayName`, `createdAt`, `updatedAt`); sessions (`createdAt`, `updatedAt`, `expiresAt`, IP and UA as stored, `current`); legal acceptances; owned rooms that still exist (name, game, visibility, timestamps); game participation within retention: `gameId`, timestamps, status, **own seat**, `outcome`, and **own actions** (`action` bodies only).
- Never included: `session.token`, password hash, `account` token columns, the placeholder email, other users' ids, usernames or display names (other participants appear as seat numbers), raw `game_session.state`, other seats' `game_event` rows, and `payload.events` (which can hold hidden draws, `games/okey/src/okey.ts:181`). Own-action events can be reviewed per game later.
- Built by a pure function from query results, so a unit test can assert the forbidden-field rules.

### 4.3 Correction

- Display name: existing `PATCH /api/me`.
- Username: on request via the privacy contact (O-10); self-service only if the owner wants it.

### 4.4 Session management

- `GET /api/me/sessions` → `{ id, createdAt, lastActiveAt, expiresAt, device (UA label), ip (as stored), current }`. Implemented with Prisma; **not** Better Auth `listSessions`, whose client documentation revokes sessions by token (verify whether 1.7.29 returns tokens).
- `DELETE /api/me/sessions/:id` (own sessions only, matched by `userId` in the same query) and `POST /api/me/sessions/revoke-others` (reauth). After the delete commits: `realtime.endSession(id, "signed_out")`, exactly like sign-out (`apps/api/src/app.ts:151`).

### 4.5 Privacy preferences

- No consent-based processing → no consent toggles. Profile gets a "Privacy" section linking to export, sessions, deletion, the legal pages, and a "reset device preferences" button for `mg.prefs.v1`.

### 4.6 Manual data subject requests

- Channel: the contact from O-2. Process document in `docs/phase6/` (6F): log in a `privacy_request` table or a private register, acknowledge, verify identity (L-18), answer within 30 days (KVKK) / one month (GDPR), record the outcome.
- Identity verification: requests from a signed-in session are verified; otherwise the plan needs counsel's answer (L-18), because there is no email.

### 4.7 Policy versioning and existing users

- `legal_acceptance` rows record Terms acceptance (`document`, `version`, `locale`, `acceptedAt`) and the 18+ declaration.
- `GET /api/me` adds `legal: { termsVersion, termsAccepted, ageConfirmed }`. The web shows a gate when either is missing.
- Server enforcement: `room:create`, `room:join` and `room:start` fail with `TERMS_REQUIRED` until accepted. Sign-in, sign-out, profile, export, sessions and deletion stay available so users can always exercise their rights (L-19).
- Existing users see the gate on their next visit after the effective date (O-19). A new Terms version with `requiresAcceptance` repeats the gate; a Privacy Policy change only shows a dismissible notice.

## 5. Account deletion design

> **Implemented in 6B (workflow) and 6C (API and UI).** Current behaviour: ACCOUNT-DELETION.md.

### 5.1 API

`POST /api/me/delete` with `{ password, confirmUsername }`: same-origin, session required, reauth by password in the same request, rate-limited (5 per 10 min). Responds 204 and clears the cookie.

### 5.2 Order of operations

Runs inside the per-user `KeyedQueue` (D12) so it is serialized with that user's `room:create|join|leave|sync` and presence updates.

1. Verify the password (Better Auth server API; exact call to confirm for 1.7.29).
2. Transaction, using the existing lock order **room → session**:
   1. If the user holds a seat: lock the room and run the existing leave logic (`removeMemberLocked`, `apps/api/src/lobby/room-service.ts:431-457`) with reason `account_deleted`. In a running game this aborts it with no winner and returns the room to waiting, exactly like leaving today (O-18); ownership passes to the next member.
   2. Collect the user's session ids.
   3. `UPDATE room SET "ownerId" = NULL WHERE "ownerId" = $user` (only closed rooms remain owned after step 1; requires the schema change in §6).
   4. Replace `$user` with a fresh `deleted:<uuid>` in `game_session.players[].userId` and `game_event.actorUserId`.
   5. Insert the `account_deletion` tombstone (HMAC of the user id).
   6. `DELETE FROM "user" WHERE id = $user` → cascades `account`, `session`, `room_member`, `legal_acceptance`.
3. After commit: `afterLeave` broadcasts and `games.afterAbort` (as today); `realtime.endSession(id, …)` for every collected session (new reason `account_deleted` in `session:ended`); delete `rl:login:<username>` (best effort); drop the user's token bucket; schedule a lobby broadcast.

### 5.3 Concurrency and integrity cases

| Case                                         | Outcome                                                                                                                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Game action from another tab during deletion | The commit transaction checks the actor's session `FOR SHARE` after the room lock (`apps/api/src/games/game-service.ts:442-450`); the delete either waits for it or the action fails with `UNAUTHENTICATED`. |
| Private emit (hand) racing the deletion      | `emitPrivate` checks sessions `FOR SHARE` (`apps/api/src/realtime/server.ts:164-178`); deleted sessions get no data and are disconnected.                                                                    |
| `room:join` from another tab                 | Serialized by the per-user queue; afterwards the session no longer exists.                                                                                                                                   |
| Two deletion requests                        | The second finds no session → `UNAUTHENTICATED`.                                                                                                                                                             |
| Lobby sweeper closing the same room          | `closeRoom` re-checks under the room lock (`room-service.ts:334-350`); whichever runs second sees the new state.                                                                                             |
| Login with the deleted username              | User not found → `INVALID_CREDENTIALS`.                                                                                                                                                                      |
| Username reuse                               | Per O-16 (release, or reserve an HMAC for a period).                                                                                                                                                         |
| Redis down                                   | Deletion still commits; the login counter expires by TTL.                                                                                                                                                    |
| API restart mid-request                      | Single transaction: either nothing happened, or the account is gone and the post-commit steps are covered by session checks and the sweeper.                                                                 |
| Backup restore later                         | Tombstone replay (RETENTION-PROPOSAL §3).                                                                                                                                                                    |

## 6. Proposed database changes (migrations in 6B unless noted)

| Change                                                                                                                                                      | Reason                             | Risk / rollback                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `room.ownerId` → nullable, relation `onDelete: SetNull`                                                                                                     | Stop cascades into others' history | Code paths reading `ownerId` for open rooms must handle `null` in types only; Phase 5 rollback keeps working (column stays) |
| Index `room ("closedAt") WHERE status = 'CLOSED'`; index `game_session ("endedAt")`; index `game_event ("actorUserId")`                                     | Purge jobs and deletion rewrite    | Additive                                                                                                                    |
| `user."lastActiveAt" timestamptz NULL` (updated at most daily on session refresh)                                                                           | Inactivity rule R2                 | Additive                                                                                                                    |
| `session."reauthAt" timestamptz NULL` (or Better Auth equivalent)                                                                                           | §4.1                               | Additive (6C)                                                                                                               |
| `legal_acceptance (id, userId FK cascade, document, version, locale, acceptedAt)`                                                                           | §4.7                               | Additive (6D)                                                                                                               |
| `account_deletion (id, userIdHmac, deletedAt)`                                                                                                              | Restore replay                     | Additive (6C)                                                                                                               |
| `privacy_request (id, kind, status, channel, receivedAt, dueAt, closedAt, userId NULL FK SetNull, notes)` (optional; a private register is enough at first) | DSR accountability                 | Additive (6F)                                                                                                               |
| Session token hashing (if Better Auth supports it cleanly)                                                                                                  | Dumps without live tokens          | Forces every user to sign in once; needs its own spike                                                                      |

## 7. Implementation phases

Each phase is one branch and one pull request, reviewed and merged by a human, with the full Phase 5 suite green. No phase deploys by itself; deployment follows `docs/DEPLOYMENT.md`.

| Phase | Scope                                                                                                                                                                                                                                                                                                                                                                                                        | Depends on                                                   | Exit criteria                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| 6A    | This audit and plan                                                                                                                                                                                                                                                                                                                                                                                          | —                                                            | Owner review of these documents                                                                           |
| 6B    | Retention and minimisation foundations: schema changes (§6 rows 1–3), daily purge job (sessions, closed rooms, finished games, tombstones) with config values, compose log rotation, nginx room-code redaction, IP truncation in app logs, Redis AOF decision, `lastActiveAt`                                                                                                                                | O-11, O-12, O-13; L-8 for log period                         | Purges proven by integration tests; no Phase 5 behaviour change; upgrade/rollback notes                   |
| 6C    | Account privacy features: reauth, sessions list/revoke, export, deletion (API + Profile UI), tombstones                                                                                                                                                                                                                                                                                                      | 6B; O-10, O-16, O-18                                         | Deletion integration and e2e tests (§8) pass; frame-level check that exports carry no other player's data |
| 6D    | Legal pages and versioning: registry, TR pages, registration changes (Terms + 18+), existing-user gate, footer links, Cookie Policy, Community Guidelines, request page                                                                                                                                                                                                                                      | Counsel-reviewed texts; **O-1, O-2 filled**; O-3, O-14, O-19 | Pages render, versions permanent, placeholder build check, gate enforced on socket events                 |
| 6E    | **Done (checkpoint).** English localization: in-house typed dictionary, language switch (stored in `localStorage`, exempt), `lang` attribute, client-side mapping of error codes, English legal texts, all eight games, bilingual How to Play (`I18N.md`, `GAME-INSTRUCTIONS.md`)                                                                                                                            | 6D                                                           | No Turkish strings left in EN mode (test); legal EN pages live                                            |
| 6F.1  | **Done (checkpoint, repository only).** Layered sign-in limits, session/socket races, log redaction, deletion journal + signed ledger + restore gate, backup/verify/restore/rehearse scripts, monitoring script, runbooks (`SECURITY-HARDENING.md`, `BACKUP-RUNBOOK.md`, `INCIDENT-RESPONSE.md`, `PRODUCTION-READINESS.md`). Nothing deployed or run on the production host; 6F.2 is the operator checkpoint | 6E                                                           | Restore rehearsal on an isolated stack passed                                                             | \n  | 6F  | Operations: incident runbook, encrypted backups + restore drill with tombstone replay, access-control register, DSR runbook, moderation procedure | O-7, O-8, O-15, O-17 | Restore drill done on a non-production stack; runbooks reviewed |
| 6G    | Launch readiness (owner and counsel): transfer safeguards (L-6, L-7), representatives (L-2, L-12), VERBIS confirmation (L-15), 5651 position (L-8, L-10), final audit, release checkpoint                                                                                                                                                                                                                    | All above                                                    | Counsel sign-off recorded; launch decision by the owner                                                   |

Recommended order inside the time budget: 6B → 6C → 6D can start drafting texts in parallel with counsel, but merges only after 6C. 6E after 6D. 6F can run alongside 6C–6E.

## 8. Test strategy

Follow red-green-refactor and the existing conventions (`bun test`, `test:integration` with Postgres + Redis, Playwright e2e on the compose stack, `smoke`).

**Unit**

- Retention cutoff calculations and config parsing (boundaries: exactly at the cutoff, clock skew).
- Export builder: property-style test feeding games with hidden state for several seats and asserting the output contains no token, hash, placeholder email, other user ids or names, raw state, or other seats' events; snapshot of the JSON schema.
- Tombstone rewrite of `players` JSON.
- Legal registry: every document has both locales, versions sorted, current version resolvable, no placeholder marker in production mode.

**Integration (Postgres + Redis)**

- Deletion while seated in a waiting room; while in a running game (abort, others' rows intact, ownership transfer, room back to waiting); with closed owned rooms (`ownerId` null, games intact); with sessions on two devices (both rows gone).
- Races: deletion vs. game commit; deletion vs. `emitPrivate`; deletion vs. `room:join`; double deletion; deletion during a sweep.
- Purge jobs: expired sessions, closed rooms after 7 days, finished games after 30 days, tombstones after R13; active games and open rooms untouched.
- Session list/revoke: cannot see or revoke another user's session; revoke disconnects the target socket.
- Terms gate: `room:create|join|start` refused until acceptance; export and deletion allowed.

**End-to-end (Playwright, two or more browsers)**

- A and B in a Batak or Okey game; A deletes the account; B sees the abort, the room survives, B's view has no errors; A's browser is signed out.
- Export from A is downloaded and checked: no B hand at any point (complements the existing frame-level hidden-information checks).
- Revoking "other sessions" in browser 1 signs out browser 2 within one event.
- Registration requires both checkboxes; legal pages render in TR and EN with no CSP violations in the console.

**Smoke / infrastructure**

- Every compose service has `logging` with rotation.
- nginx access log for `/oda/<code>` contains the placeholder, not the code.
- Redis persistence setting matches the decision.

**Operational**

- Restore drill script on an isolated stack: restore an older dump, replay tombstones, assert deleted users are absent.

## 9. Launch blockers (summary)

1. Controller identity, address and contact (O-1, O-2).
2. Counsel-reviewed Privacy Policy, KVKK notice, Terms, Cookie Policy (6D).
3. Account deletion and export (6C).
4. Retention jobs and log rotation (6B).
5. KVKK Art. 9 safeguard for Cloudflare (L-6).
6. EU/UK representative and DSA representative decisions, if those markets are targeted (L-2, L-12).
7. Age policy and its assessment (O-3, L-10).
8. Backup encryption and deletion replay (6F).
9. Incident response runbook with contacts (6F, O-15).

## 10. Not done in 6A, by design

No code, schema, config or infrastructure change; no push, merge or deploy; no production access, credential use or vendor setting change; no contract accepted; no filing with any authority. Legal texts are not drafted yet: they need O-1/O-2 and counsel first.
