# Phase 6A — Data inventory

Status: **planning draft, read-only audit of `main` at `dd47a9c`**. Nothing here is legal advice or a certification. Every "proposed legal basis" is a hypothesis for the lawyer to confirm or reject (see `LEGAL-REVIEW-QUESTIONS.md`).

Scope: the repository only. Production hosts, the Cloudflare account, `.env` files and backups were **not** inspected. Where production behaviour depends on host configuration the repository does not contain, the entry says "unknown (host config)".

Ground rules used in this inventory:

- A username, display name, user id, session id, IP address or user agent is **personal data** (GDPR Art. 4(1), Recital 26 and 30; KVKK Art. 3(1)(d)). Pseudonymous does not mean anonymous.
- The game record of a user is personal data as long as it can be linked to a user id, including through `game_session.players` JSON or `game_event.actorUserId`.
- "Access" means who can read the data in practice, not who is supposed to.

## Update after Phase 6B and 6C

The entries below describe `main` at `dd47a9c` and are kept as the audit record. On `feat/phase6-privacy-compliance` (not deployed):

| Item       | Change                                                                                                                                                                                                                                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1         | `lastActiveAt` added; username changeable; self-service deletion                                                                                                                                                                                                                                                                                    |
| D3         | The user sees their own sessions with IP and user agent (never the token) and can revoke them                                                                                                                                                                                                                                                       |
| D5, D7, D8 | Deletion removes the owner's room text and replaces the id in game records; retention exists but is dry-run by default                                                                                                                                                                                                                              |
| D9         | New counters: `rl:reauth:` by session id (15 min); `rl:export:` (1 h) and `rl:username:` (24 h) by user id, removed on account deletion                                                                                                                                                                                                             |
| 6D         | New table `legal_acceptance` (D18: terms version, adult self-declaration, notice versions shown, language, server time; included in the export). New counter `rl:reauth-acct:` by user id (1 h, 20 attempts), removed on deletion and cleared by a password sign-in. New setting `LEGAL_CONFIG_FILE` (operator details, not stored in the database) |
| New        | `account_deletion` (keyed hash and date, no expiry yet) and `legal_hold` (subject id and case reference)                                                                                                                                                                                                                                            |
| Section 5  | Access/copy, correction, erasure and session control are self-service; a contact page exists; as of 6D draft privacy and KVKK notices exist but are unapproved                                                                                                                                                                                      |

## 1. Summary table

| #   | Category                              | Where                                      | Retention today                                           | Deleted when                                                 |
| --- | ------------------------------------- | ------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------ |
| D1  | Account identity                      | Postgres `user`                            | Indefinite                                                | Never (no account deletion exists)                           |
| D2  | Password credential                   | Postgres `account`                         | Indefinite                                                | Never                                                        |
| D3  | Sessions (token, IP, user agent)      | Postgres `session`                         | 30-day sliding expiry; expired rows not purged by the app | Sign-out (current session), password change (other sessions) |
| D4  | Verification records                  | Postgres `verification`                    | n/a (no flow writes it today)                             | n/a                                                          |
| D5  | Rooms (name, code, owner, timestamps) | Postgres `room`                            | Indefinite; closed rooms are kept                         | Never (status `CLOSED`, code cleared)                        |
| D6  | Room membership and presence          | Postgres `room_member`                     | While seated                                              | Leave, expiry, room close                                    |
| D7  | Game sessions (full state, players)   | Postgres `game_session`                    | Indefinite                                                | Never, except by cascade                                     |
| D8  | Game events (actions, hidden draws)   | Postgres `game_event`                      | Indefinite                                                | Never, except by cascade                                     |
| D9  | Rate-limit counters                   | Redis (AOF persisted)                      | 1 min to 15 min TTL                                       | TTL                                                          |
| D10 | In-memory runtime data                | API process                                | Process lifetime                                          | Restart, pruning                                             |
| D11 | API application logs                  | stdout → Docker log driver                 | Unknown (host config); no rotation in repo                | Unknown                                                      |
| D12 | nginx access/error logs               | stdout/stderr → Docker log driver          | Unknown (host config); no rotation in repo                | Unknown                                                      |
| D13 | Cloudflare edge and tunnel data       | Cloudflare                                 | Per Cloudflare terms and plan                             | Per Cloudflare                                               |
| D14 | Browser storage                       | Cookie + `localStorage`                    | Cookie: 30 days sliding; prefs: until cleared             | Sign-out clears the cookie; prefs stay                       |
| D15 | Database backups                      | Host filesystem (`pg_dump` in deploy docs) | Undefined                                                 | Manual                                                       |
| D16 | CI artefacts                          | GitHub Actions                             | 7 days                                                    | Automatic                                                    |
| D17 | User-generated text                   | `user.name`, `room.name`                   | As D1, D5                                                 | As D1, D5                                                    |
| D18 | Terms acceptance record (6D)          | Postgres `legal_acceptance`                | As the account; period open (L-14)                        | Cascade on account deletion                                  |

## 2. Detailed entries

### D1 — Account identity (`user`)

- **Fields:** `id` (random, Better Auth), `name` (display name, 1–32 chars, any script), `email` (always the placeholder `<uuid>@users.invalid`), `emailVerified` (false), `image` (unused, null), `username` (unique, normalised ASCII), `displayUsername`, `createdAt`, `updatedAt`.
- **Source:** `packages/database/prisma/schema.prisma:15-31`; registration at `apps/api/src/auth/routes.ts:51-88` (placeholder email at line 65, `PLACEHOLDER_EMAIL_DOMAIN` line 32); input rules `packages/shared/src/auth.ts` (`USERNAME_*`, `DISPLAY_NAME_MAX`, `DisplayNameSchema`). D7 in `docs/DECISIONS.md` records the username-only design.
- **Purpose:** create and identify the player account; show the player to others in rooms and the lobby.
- **Who sees it:** the user (`GET /api/me`); **every authenticated user** sees username and display name of room members (`apps/api/src/lobby/room-service.ts:93-94`) and the room owner's display name in the public lobby list (`room-service.ts:129`); operators with host or database access.
- **Retention / deletion:** indefinite; no deletion path exists. Display name can be changed (`PATCH /api/me`, `routes.ts:131-137`); username cannot.
- **External recipients:** Cloudflare (in transit, TLS terminated at the edge; see DATA-FLOWS).
- **Proposed basis (legal review):** GDPR Art. 6(1)(b); KVKK Art. 5(2)(c). The placeholder email is not personal data by itself but is unique per user and therefore an identifier; it should be treated as such.
- **Risks:** (a) no erasure path (GDPR Art. 17, KVKK Art. 7 and 11); (b) display names are free text and may contain a real name — a user can disclose more than the service needs; (c) the placeholder email is a permanent identifier that is never used.
- **Remediation:** account deletion (MASTER-PLAN 6C); copy at the display-name field ("don't use your real name"); keep the placeholder but exclude it from exports and logs.

### D2 — Password credential (`account`)

- **Fields:** `id`, `accountId` (= user id), `providerId` (`credential`), `userId`, `password` (Better Auth password hash), token columns (`accessToken`, `refreshToken`, `idToken`, expiry, `scope`) — always null because no OAuth provider is configured.
- **Source:** `schema.prisma:46-65`; `apps/api/src/auth/auth.ts:37-43`.
- **Purpose:** authentication.
- **Who sees it:** only the database and operators with database access. Never returned by any route.
- **Retention / deletion:** indefinite. Cascades with `user` (`onDelete: Cascade`, line 53).
- **External recipients:** the **plaintext password** passes through Cloudflare inside the TLS-terminated request body on register, login and password change.
- **Proposed basis:** GDPR Art. 6(1)(b) and Art. 32; KVKK Art. 5(2)(c), Art. 12.
- **Risks:** hashes in every database dump (D15); plaintext in transit at Cloudflare.
- **Remediation:** never export; backup encryption (RETENTION-PROPOSAL §5); document Cloudflare as a processor that sees credentials in transit.

### D3 — Sessions (`session`)

- **Fields:** `id`, `token` (the bearer secret behind the cookie), `expiresAt`, `createdAt`, `updatedAt`, `ipAddress` (from `x-real-ip`, i.e. the client IP that nginx took from `CF-Connecting-IP`), `userAgent`, `userId`.
- **Source:** `schema.prisma:33-44`; `auth.ts:15-16` (30-day TTL, 1-day refresh), `auth.ts:31-36` (no cookie cache), `auth.ts:60` (`ipAddressHeaders: ["x-real-ip"]`); nginx `infrastructure/nginx/default.conf.template:7-8, 35-36`.
- **Purpose:** keep the user signed in; immediate revocation (D11); IP/UA are recorded by Better Auth by default and are **not used by any application logic**.
- **Who sees it:** the API; operators. No route lists sessions.
- **Retention / deletion:** row deleted on sign-out (current session) and on password change (other sessions, `revokeOtherSessions: true`, `routes.ts:147`). Expired rows are not purged by any job in the repository; whether Better Auth removes an expired row when it is next looked up must be verified for 1.7.29 — rows for sessions never presented again can stay forever.
- **External recipients:** Cloudflare sees the cookie in transit.
- **Proposed basis:** session: GDPR Art. 6(1)(b); IP/UA: Art. 6(1)(f) (security) — or drop them. KVKK Art. 5(2)(c) and 5(2)(f).
- **Risks:** (a) **tokens are stored as-is**, so a database dump or backup is enough to hijack live sessions; (b) IP and UA are collected without a use; (c) unbounded growth of expired rows; (d) no way for a user to see or end other sessions without changing the password.
- **Remediation:** purge job for expired rows; decide whether IP/UA are needed (if kept: show them in the session list, purge with the session); session list and per-session revocation (6C); backups encrypted and rotated.

### D4 — Verification (`verification`)

- **Fields:** `identifier`, `value`, `expiresAt`, timestamps. **Source:** `schema.prisma:67-77`.
- **Today:** no flow writes it (no email verification, no password reset — D7). Expected empty; confirm in production with a row count (owner action, read-only).
- **Risk:** low. Keep in the inventory so a future email/reset feature does not add data silently.

### D5 — Rooms (`room`)

- **Fields:** `id`, `code` (join code, cleared on close), `name` (free text, same rules as display name: `packages/shared/src/room.ts:21`), `gameId`, `visibility`, `capacity`, `ownerId`, `status`, `config`, `version`, `createdAt`, `updatedAt`, `lastActivityAt`, `closedAt`.
- **Source:** `schema.prisma:94-117`; `apps/api/src/lobby/room-service.ts` (create, close at 334-350, ownership transfer at 446-447).
- **Purpose:** matchmaking among friends.
- **Who sees it:** all authenticated users see public waiting rooms (name, owner display name, member count) via `GET /api/rooms` and `lobby:rooms`; anyone with the code can join a private room. The invite URL contains the code (`/oda/<code>`, `apps/web/src/components/game/game-header.tsx:12`) and is therefore written to nginx access logs (D12) and visible to Cloudflare.
- **Retention / deletion:** **closed rooms are never deleted**; they keep `name`, `ownerId` (the last owner) and timestamps indefinitely.
- **Cascade hazard:** `Room.owner` is `onDelete: Cascade` (`schema.prisma:104`) and `GameSession.room` is `onDelete: Cascade` (line 149). Deleting a user would delete every room they own **including the game history of every other player in those rooms**. Any deletion design must change this first.
- **Proposed basis:** GDPR Art. 6(1)(b); KVKK Art. 5(2)(c).
- **Remediation:** schema change (owner nullable or tombstoned); retention for closed rooms.

### D6 — Room membership and presence (`room_member`)

- **Fields:** `roomId`, `userId` (unique), `seat`, `ready`, `joinedAt`, `disconnectedAt`.
- **Source:** `schema.prisma:119-133`; presence `room-service.ts:286-301`, sweep `apps/api/src/lobby/gateway.ts:238-276`.
- **Purpose:** one seat per user, reconnect grace (D17: 300 s).
- **Who sees it:** room members see seat, ready and online state plus a reconnect deadline.
- **Retention:** deleted on leave, expiry or close. Good as is.
- **Proposed basis:** GDPR Art. 6(1)(b); KVKK Art. 5(2)(c).

### D7 — Game sessions (`game_session`)

- **Fields:** `id`, `roomId`, `gameId`, `status`, `version`, `state` (**full authoritative state, including every player's hidden cards/tiles**), `config`, `players` (JSON `[{seat, userId, roomSeat}]`), `outcome`, timestamps.
- **Source:** `schema.prisma:145-163`; creation `apps/api/src/games/game-service.ts:167-195`; commit `game-service.ts:429-487`; `wasTimedOut` queries `players` by `userId` (`room-service.ts:362-374`).
- **Purpose:** authoritative play, reconnect, restart recovery; after the game ends, only `room:closure` (`wasTimedOut`) and `game:sync` of the last game read it.
- **Who sees it:** clients only receive projections (`docs/SECURITY.md`, "Game state and hidden information"); operators see everything.
- **Retention:** indefinite. Completed/aborted games have no documented further purpose.
- **Proposed basis:** while active: GDPR Art. 6(1)(b); afterwards: Art. 6(1)(f) for dispute/integrity review — needs a justified, limited period, or deletion.
- **Risks:** history linked to user ids forever; `players` JSON is not a foreign key, so a naive user deletion leaves the id behind.
- **Remediation:** retention purge (RETENTION-PROPOSAL); pseudonymise `players[].userId` on account deletion.

### D8 — Game events (`game_event`)

- **Fields:** `gameSessionId`, `version`, `actorUserId` (not a foreign key), `actionId` (client-generated UUID), `type`, `payload` (`{seat, action, events}`), `createdAt`.
- **Source:** `schema.prisma:165-183`; written at `game-service.ts:186-193, 220-222, 466-480`.
- **Hidden information:** `payload.events` can contain private data of the actor, e.g. Okey draws store the drawn tile (`games/okey/src/okey.ts:181`, `games/okey/src/okey101.ts:314`). **Raw events must never appear in another user's export**, and an own export must be reviewed per game.
- **Retention:** indefinite. **Proposed basis:** as D7.
- **Remediation:** as D7; export uses projections, never raw rows.

### D9 — Redis rate-limit counters

- **Keys:** `rl:http:*` — `@fastify/rate-limit` global and per-route limits, keyed by client IP (`apps/api/src/app.ts:84-91`; per-route limits at `routes.ts:55, 92, 141`); exact key format to confirm against `@fastify/rate-limit` 11.3.0. `rl:login:<normalised username>` — `AttemptLimiter`, 10 attempts per 15 min (`app.ts:150`, `apps/api/src/infra/limiter.ts:17-27`).
- **TTL:** 1 min (global), 10 min (register, password change), 1 min (login route), 15 min (login attempts, `EXPIRE … NX`).
- **Persistence:** Redis runs with `--appendonly yes` (`compose.yaml`, redis service), so keys are written to the `redisdata` volume until expiry and AOF rewrite.
- **Purpose:** abuse prevention. **Proposed basis:** GDPR Art. 6(1)(f); KVKK Art. 5(2)(f).
- **Risk:** low (short TTL). The AOF file may keep expired IPs until a rewrite. Consider whether AOF is needed at all now that sessions live only in Postgres (D11).

### D10 — In-memory runtime data

- `TokenBuckets` keyed by user id (`apps/api/src/infra/token-bucket.ts`), pruned after 10 min idle (`gateway.ts:271`).
- `socket.data` (`userId`, `sessionId`, `sessionExpiresAt`) and Socket.IO rooms `user:<id>`, `session:<id>` (`apps/api/src/realtime/server.ts:9-20`).
- Game runtimes (state in memory) in `GameService`.
- Lost on restart. Low risk, but **account deletion must end these** (sockets disconnected, runtimes dropped).

### D11 — API application logs

- **Source:** Fastify logger (pino) at `app.ts:64-76`, level from `LOG_LEVEL` (default `info`).
- **Content:** at `info`, Fastify logs every HTTP request with method, URL, host and **remote address** (the real client IP, because `trustProxy` is on in compose) and the response status and time. Cookie, authorization and set-cookie headers are redacted (`app.ts:70`). Health routes log at `warn` (`apps/api/src/http/health.ts:24`). Socket.IO traffic is attached to the raw HTTP server and is not logged by Fastify. Errors log `gameSessionId` and error objects.
- **Storage:** stdout → Docker. `compose.yaml` sets **no `logging:` options**, so the default `json-file` driver applies with no size limit unless the host's `daemon.json` sets one — unknown (host config).
- **Proposed basis:** GDPR Art. 6(1)(f); KVKK Art. 5(2)(f), possibly 5(2)(ç) if Law 5651 traffic-data retention applies (COMPLIANCE-MATRIX §6).
- **Risks:** unbounded retention of IPs and URLs.
- **Remediation:** compose `logging:` with rotation; a retention decision; consider logging a truncated IP.

### D12 — nginx logs

- **Source:** `infrastructure/nginx/default.conf.template`; image `nginxinc/nginx-unprivileged:1.29-alpine` (`infrastructure/docker/web.Dockerfile`), whose default access log is the `combined` format to stdout. Only `/healthz` disables it (line 26).
- **Content:** real client IP (`real_ip_header CF-Connecting-IP`, lines 7-8), timestamp, request line (including `/oda/<room code>` paths and Socket.IO query strings with the Engine.IO `sid`), status, bytes, referer, **user agent**.
- **Storage / retention:** as D11 (Docker default driver, host config unknown).
- **Proposed basis / risks / remediation:** as D11. Room codes in logs are access tokens for private rooms; once the room closes the code is cleared and can be reused, so old log lines can point at a different, later room.

### D13 — Cloudflare

- **Data:** every request and response, including cookies, request bodies (passwords on register/login/password change), WebSocket frames (game projections, private hands), client IP, user agent, TLS metadata. Possible Cloudflare cookies (`__cf_bm`, `cf_clearance`) depending on zone settings — unknown (Cloudflare account not inspected).
- **Role:** processor for the site (Cloudflare Customer DPA), and independent controller for some of its own security and analytics processing per its privacy policy. To be confirmed by legal review.
- **See:** DATA-FLOWS §3 and COMPLIANCE-MATRIX §7.

### D14 — Browser storage

| Item                              | Type                                                                                                                                     | Content                                                                                                                                            | Lifetime                 | Source                                        |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------- |
| Session cookie                    | Cookie, `HttpOnly`, `SameSite=Lax`, `Secure` in production, prefix `magdurlar` (Better Auth adds `__Secure-` when secure cookies are on) | Session token                                                                                                                                      | 30 days, sliding (1 day) | `auth.ts:56-61`                               |
| Gameplay and language preferences | `localStorage` key `mg.prefs.v1`                                                                                                         | sound on/off, volume, turn sound, motion, vibration, move confirmation, interface language (`language`: `tr` or `en`, 6E). Not sent to the server. | Until cleared            | `apps/web/src/lib/prefs.ts:3, 25, 66, 77, 92` |
| Okey rack arrangement             | In-memory React state                                                                                                                    | Tile order, unsent groups                                                                                                                          | Page lifetime            | D18 in `docs/DECISIONS.md`                    |

- No `sessionStorage`, IndexedDB, analytics or third-party scripts. CSP limits every fetch to `'self'` (`infrastructure/nginx/security-headers.conf`). Fonts are self-hosted (`apps/web/src/styles.css:12-28`).
- Browser APIs used on user action only: clipboard write for invite links (`game-header.tsx:15`), `navigator.vibrate` when the vibration preference is on (`apps/web/src/components/game/feedback.tsx:53`), `AudioContext` for sounds (`apps/web/src/lib/audio.ts`). None of them reads data from the device.
- The only outbound link is the GitHub repository in the footer (`apps/web/src/components/layout.tsx:59`): plain navigation, no embed.
- **ePrivacy view:** the session cookie is strictly necessary for a service the user asked for; the preference key stores a setting the user chose. Both look exempt from consent under Art. 5(3) ePrivacy, PECR Schedule A1 and the KVKK cookie guidance, subject to legal review. A cookie notice is still needed (transparency).

### D15 — Backups

- **Repository evidence:** only the manual `pg_dump` command in `docs/DEPLOYMENT.md` (Phase 5 upgrade step 1), writing an **unencrypted plaintext SQL file** (`backup-phase4.sql`) to the host. No schedule, encryption, off-site copy or retention is defined. Kopia, R2 or any remote backup is **not mentioned anywhere in the repository**.
- **Content:** everything in D1–D8, including password hashes and live session tokens.
- **Risks:** a backup file is a full account-takeover kit until its sessions expire; deleted accounts reappear after a restore.
- **Remediation:** RETENTION-PROPOSAL §5 (encryption, rotation, deletion replay). Owner to confirm what exists in production (LEGAL-REVIEW-QUESTIONS O-7).

### D15a — Deletion journal, ledger snapshots and backup scripts (6F.1)

- **What:** `deletions.jsonl` on the `ledgerdata` volume (HMAC of the user id and deletion time, hourly heartbeat, a MAC per line; no user id, name or address); signed ledger snapshots (the same hashes **plus every legal hold: user ids and case references**); `backup-*` directories (dump, ledger, journal copy, manifest, checksums) under an owner-only directory outside the repository.
- **Retention:** journal and snapshots are kept indefinitely by design (a deletion must outlive any backup); backups are never pruned by the scripts. **Period to be decided (legal question L-22).**
- **Risks:** a backup is a full dump of personal data; a snapshot reveals which user ids are under hold; the journal alone reveals nothing readable without the key.
- **Logs:** API logs now carry method and path only; nginx logs drop query strings and room codes and keep the client address (possible Law 5651 record, L-8).

### D16 — CI artefacts

- `.github/workflows/ci.yml:72-80` uploads Playwright reports and test results **on failure**, kept 7 days. They contain only throwaway test accounts from the isolated e2e stack. No production data reaches CI. Low risk; keep it that way (no production dumps in fixtures).

### D17 — User-generated text

- Display names and room names are the only user-written text shown to others. There is **no chat**, no avatars, no uploads. No reporting or moderation tool exists.
- Relevance: makes the service a host of user content for Law 5651 (hosting provider), the EU DSA (hosting service, possibly an online platform) and the UK Online Safety Act (user-to-user service). See COMPLIANCE-MATRIX §6 and §9.

## 3. Data the service does **not** collect (verified in code)

Email (real), phone, real name (unless typed as a display name), date of birth or age, location, payment data, device identifiers, advertising identifiers, contacts, analytics events, IP-based geolocation, precise timestamps of browsing outside the app, special-category data (GDPR Art. 9; KVKK Art. 6).

## 4. Access permissions today

- **No admin role, admin UI or support tooling** exists in the code.
- Anyone with shell access to the production host (and the Docker socket) can read all of D1–D12 and D15, including session tokens. Who holds that access, from where, and with what authentication is not in the repository (LEGAL-REVIEW-QUESTIONS O-8).
- Anyone with access to the Cloudflare account can see traffic analytics and change edge settings.
- The GitHub repository is public source code; it holds no user data.

## 5. Data subject rights today

| Right                        | Available today                                                 |
| ---------------------------- | --------------------------------------------------------------- |
| Information (notice)         | **No** — no privacy notice, KVKK notice, terms or cookie notice |
| Access / copy                | Partial — `GET /api/me` (id, username, display name, createdAt) |
| Rectification                | Display name only; username immutable                           |
| Erasure                      | **No**                                                          |
| Restriction / objection      | No process                                                      |
| Portability                  | **No**                                                          |
| Session control              | Sign out (current), password change (all others)                |
| Contact channel for requests | **No** — no published contact                                   |

**6E.** The interface language is a user-chosen local setting stored inside the existing `mg.prefs.v1` record: no new cookie, no new storage key, nothing sent to a server (except that registration and Terms acceptance record the language the user saw as `locale`, which 6D already stored). It needs no consent banner. The storage inventory is otherwise unchanged: the session cookie and `mg.prefs.v1` only (checked by `e2e/i18n.e2e.ts`).
