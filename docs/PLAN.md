# Mağdurlar Games — Phase 1 Foundation Plan

## Context

The repo (yagizylldrm/magdurlar-games, branch feat/foundation) holds only README.md and .gitignore. Phase 1 builds the shared platform for a self-hosted, Turkish-language, multiplayer tabletop site (games.magdurlar.dev): repo and infra, auth, realtime lobby, a server-authoritative game engine (checked with a test-only fixture game), and the frontend shell. None of the eight production games are built in this phase.

**Operator decisions (final):** sign-up is username-only, with an internal placeholder email; the default registration policy is **open** (configurable); push feat/foundation to origin at milestone boundaries (never force-push, never touch main).

**Environment checked:** Bun 1.4.5, Node 26.13, Docker 29.10 / Compose v5.8 (Docker Desktop arm64; production is x86_64, so images must be multi-arch), codex-cli 0.172 (gpt-6.2-sol is in the models cache; confirm with a ping before the first review), rtk 1.3, gh 2.105. There is no local Redis, so Redis runs only in Docker.

## Pinned stack (checked against npm and docs, 2026-12-05)

| Area               | Choice                                                                                                                                                                                          | Notes                                                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runtime/workspaces | Bun 1.4.x, commit bun.lock                                                                                                                                                                      | Base image oven/bun:1.4-slim (user bun)                                                                                                                |
| Language           | **TypeScript 6.0.x**, strict + noUncheckedIndexedAccess                                                                                                                                         | TS 7.0 (native) is npm latest, but tooling compat is unproven. Re-evaluate in Phase 2 (DECISIONS)                                                      |
| Lint/format        | **Biome 2.6**                                                                                                                                                                                   | One tool; noRestrictedImports keeps the engine out of web                                                                                              |
| API                | Fastify 5.12, fastify-type-provider-zod 7, @fastify/helmet, @fastify/rate-limit (Redis store)                                                                                                   |                                                                                                                                                        |
| Realtime           | Socket.IO 4.8 attached to fastify.server                                                                                                                                                        | M1 spike must prove the WS upgrade under Bun's node:http. If it fails: record the blocker in DECISIONS and escalate (fallback: run the API on Node 26) |
| Auth               | better-auth 1.7.x + username plugin + Prisma adapter                                                                                                                                            | Fastify catch-all /api/auth/* via fromNodeHeaders (official guide)                                                                                     |
| DB                 | PostgreSQL 18 (alpine image), **Prisma 7.10.x** (prisma-client generator, @prisma/adapter-pg, prisma.config.ts)                                                                                 | Prisma 8 is RC and outside better-auth's peer range (^7)                                                                                               |
| Cache/limits       | Redis 8 (alpine), ioredis                                                                                                                                                                       |                                                                                                                                                        |
| Validation         | Zod 4.x (one version across workspaces)                                                                                                                                                         |                                                                                                                                                        |
| Web                | React 19, Vite 8, @vitejs/plugin-react 6, React Router (library mode), TanStack Query 5, Tailwind 4 (@tailwindcss/vite), shadcn/ui (CLI-copied components), better-auth/react, socket.io-client | Self-hosted fonts via @fontsource; no external CDNs                                                                                                    |
| Tests              | bun test (unit + integration), Playwright 1.65 (E2E)                                                                                                                                            | Playwright files use *.e2e.ts under e2e/ so bun test skips them                                                                                        |
| Edge               | nginx-unprivileged (stable-alpine)                                                                                                                                                              | Same-origin proxy                                                                                                                                      |
| CI                 | GitHub Actions + oven-sh/setup-bun                                                                                                                                                              |                                                                                                                                                        |

## Repository layout

\`\`\`
apps/web React SPA (never imports game-engine or games/_)
apps/api            Fastify + Socket.IO + Better Auth; composition root
packages/shared     Zod schemas, socket event contracts, error codes, game catalog metadata, view types
packages/game-engine  Engine runtime, RNG, turn/round/team/bidding helpers (server-only)
packages/database   Prisma schema, migrations, generated client, client factory
packages/config     tsconfig presets (base, node, web)
games/fixture       Test-only fixture game (registered only when test games are enabled)
infrastructure/     docker/, nginx/, scripts (smoke.sh)
e2e/                Playwright specs
docs/               PLAN, ARCHITECTURE, DECISIONS, SECURITY, TASKS, HANDOFF, REVIEW
\`\`\`
Package scope: @magdurlar/_. Root scripts: dev, test, test:integration, test:e2e, lint, format, typecheck, build, smoke.

## Core architecture decisions

1. **Modular monolith, single API instance.** No Socket.IO Redis adapter. Postgres row locks plus optimistic versioning keep correctness safe even if a second instance starts by mistake.
2. **Source of truth.** Postgres holds users/sessions (Better Auth), rooms, members, game sessions, snapshots and events. Redis holds rate-limit counters and the Better Auth secondaryStorage (session cache + auth rate limits). In-memory holds socket↔user maps and live GameRuntime instances.
3. **Same origin.** nginx serves / (static build in prod, Vite proxy + HMR in dev) and proxies /api and /socket.io to the API. CORS stays off.
4. **Identity is always server-derived.** It comes from the session on the HTTP request or socket handshake. Client payloads never carry userId, seat or owner fields.
5. **Lobby mutations go through Socket.IO with acks. HTTP is for reads** (/api/me, /api/games, /api/rooms, profile update).
6. **Game engine is pure and transport-agnostic.** The API's game service wires it to persistence and sockets.

## Data model (Prisma)

- Better Auth tables (User, Session, Account, Verification), generated with the Better Auth CLI. User gets username (unique, normalized), displayUsername and name (= display name).
- Room: id, code (unique, 6 chars from an unambiguous alphabet via crypto), name, gameId, visibility PUBLIC|PRIVATE, capacity, ownerId, status WAITING|IN_GAME|CLOSED, config Json, version Int, timestamps, closedAt.
- RoomMember: roomId, userId, seat, ready, joinedAt, disconnectedAt?; **unique(roomId,userId), unique(roomId,seat)**.
- GameSession: id, roomId, gameId, status, version, state Json (server-only), config Json, outcome Json?, timestamps.
- GameEvent: id, gameSessionId, version, actorUserId?, actionId?, type, payload Json, createdAt; **unique(gameSessionId,version), unique(gameSessionId,actorUserId,actionId)**.
- Rule: at most one seat per user across non-CLOSED rooms. Enforced inside the join transaction with pg_advisory_xact_lock(hash(userId)).

## Shared contracts (packages/shared)

- Ack<T> = {ok:true,data:T} | {ok:false,error:{code:ErrorCode,message:string,details?}}.
- ErrorCode: UNAUTHENTICATED, FORBIDDEN, VALIDATION_ERROR, RATE_LIMITED, NOT_FOUND, ROOM_FULL, ALREADY_IN_ROOM, NOT_IN_ROOM, NOT_OWNER, NOT_ALL_READY, NOT_ENOUGH_PLAYERS, GAME_NOT_AVAILABLE, INVALID_STATE, STALE_VERSION, DUPLICATE_ACTION, NOT_YOUR_TURN, ILLEGAL_ACTION, INTERNAL. The web app maps codes to Turkish text.
- ClientToServer: room:create, room:join {code}, room:leave, room:setReady {ready}, room:updateSettings (owner, WAITING only), room:start, room:sync, game:action {roomId, actionId uuid, expectedVersion, action}, game:sync.
- ServerToClient: room:state (full RoomSnapshot + version, sent on every change; reconnect-safe), lobby:rooms (public WAITING list delta), game:state (projection for this recipient + version), session:ended.
- Game catalog: 8 entries (okey-101, okey, tavla, dama, satranc, ihaleli-batak, esli-batak, pisti) with Turkish names, player ranges, team flag and availability "planned". All show "Yakında" (coming soon) in Phase 1.
- API handler wrapper defineEvent(schema, handler): checks that the ack is a function, parses with Zod, applies the per-user event rate limit, maps thrown DomainError → Ack error, and logs INTERNAL without leaking details.

## Game engine interface (packages/game-engine)

\`\`\`ts
interface GameDefinition<Cfg, S, A, PV, SV> {
id: string; minPlayers: number; maxPlayers: number; teams?: TeamLayout;
configSchema: ZodType<Cfg>; actionSchema: ZodType<A>;
setup(ctx: { seats: SeatInfo[]; config: Cfg; rng: Rng }): S;
validate(state: S, seat: number, action: A): Result<void, GameRuleError>;
apply(state: S, seat: number, action: A, ctx: { rng: Rng }): { state: S; events: EngineEvent[] };
activeSeats(state: S): number[]; // turn handling
outcome(state: S): Outcome | null; // completion + scores/teams
projectForPlayer(state: S, seat: number): PV; // hidden info filtered
projectForSpectator(state: S): SV;
}
\`\`\`

- GameRuntime: holds {state, version, recent actionIds}. submit() runs through a per-game serial promise queue and does: schema parse → duplicate check → version check → turn/validate → apply on structuredClone → persistence hook (transaction: GameSession update WHERE version=n, plus GameEvent insert) → commit to memory → emit projections. Any throw leaves state untouched.
- Helpers: TurnOrder (rotation, skip, direction), RoundTracker + ScoreBoard (per-seat/per-team totals), Teams (partner seat mapping), Bidding (auction: bid/pass, min increments, winner, contract).
- RNG: interface Rng { int(maxExclusive), shuffle(arr) }. CryptoRng uses crypto.getRandomValues with rejection sampling (unbiased). SeededRng (sfc32) is for tests only. Production code paths reject SeededRng via a factory guard.
- Registry: built from production game modules (empty in Phase 1) plus games/fixture **only if** ENABLE_TEST_GAMES=true **and** NODE_ENV≠production. Startup refuses the combination with production.
- Fixture game: 2–4 players, private hands (hidden info), a draw pile, turn order, a team mode and a mini bidding round, scoring, and completion. Small enough to test exhaustively.
- **Restart behavior (docs/ARCHITECTURE.md):** every accepted action persists the snapshot and event atomically before it is broadcast. On boot, IN_GAME sessions rehydrate lazily from the latest snapshot. Snapshots hold already-drawn randomness, so no RNG state is needed. RoomMember.disconnectedAt is set to now for everyone at boot, which starts a fresh reconnect grace.

## Security invariants (→ docs/SECURITY.md)

- Session cookies: httpOnly, SameSite=Lax, Secure in production (useSecureCookies when NODE_ENV=production). trustedOrigins=[PUBLIC_ORIGIN].
- Non-auth state-changing HTTP routes require Origin == PUBLIC_ORIGIN. The Socket.IO allowRequest rejects a foreign or missing Origin. The io.use middleware resolves the session via auth.api.getSession and stores userId/sessionId in socket.data. On sign-out (Better Auth after-hook) and when a periodic expiry check fails, that session's sockets are disconnected.
- Registration: REGISTRATION_MODE=open|invite|closed (default open). invite compares REGISTRATION_INVITE_CODE in constant time. Enforced in a Better Auth before-hook. Username: ASCII [a-z0-9_.], 3–20 chars, ASCII-only lowercasing (no Turkish locale casing), reserved names blocked. Display name: 1–32 chars, NFC, Turkish letters allowed, control/bidi characters rejected. Password: 10–128 chars. Placeholder email: <random-uuid>@users.invalid, never shown.
- Rate limits: Better Auth rateLimit backed by Redis (sign-in/sign-up strict), @fastify/rate-limit with Redis for /api, and a per-user token bucket for socket events.
- Client IP: nginx sets X-Real-IP (from CF-Connecting-IP only via set_real_ip_from for trusted proxy ranges, configurable). The API trusts only X-Real-IP and is unreachable except through nginx.
- Authorization lives in the service layer: owner-only start/settings, member-only ready/leave, seat-bound game actions. A reconnect only rebinds sockets for the same userId, so seat takeover is impossible.
- Hidden info: clients only ever get projectForPlayer/projectForSpectator. Raw state never leaves the API. Tests assert other players' hand contents never appear in any emitted payload.
- Game engine and games/* are never imported by apps/web. Enforced by Biome noRestrictedImports plus a CI script that greps apps/web/dist for engine marker symbols.
- Postgres/Redis have no published ports in prod. Dev publishes them on 127.0.0.1 only. Containers run as non-root (bun, nginx-unprivileged, postgres/redis default users). Secrets come only from env. .env.example has placeholders.
- Helmet with a strict CSP (self only; ws/wss same-origin).

## Milestones

### M1 — Repository and infrastructure

- Workspaces, tsconfig presets, Biome, root scripts, bun.lock, .editorconfig, .gitignore additions (.env*, !.env.example, dist, generated, playwright reports).
- API skeleton: env parsing (Zod, fail fast), /api/health/live and /api/health/ready (DB + Redis), pino logging with redaction, graceful shutdown (SIGTERM/SIGINT → stop accepting → io.close → fastify.close → prisma/redis disconnect, 10s cap). Socket.IO attached, with a ping event for the spike.
- Prisma package: config, initial migration (Better Auth + domain tables), client factory.
- Web skeleton: Vite + Tailwind + shadcn init, plus a placeholder page.
- Docker: multi-stage Dockerfiles (api, web→nginx). compose.yaml (prod-like: nginx:8080 bound to 127.0.0.1, api, one-shot migrate, postgres, redis, named volumes, healthchecks, init: true, depends_on service_healthy, internal network). compose.dev.yaml override (bind mounts, bun --watch, Vite HMR through nginx, loopback DB/Redis ports).
- CI workflow: install → lint → typecheck → unit → integration (postgres/redis services) → build → engine-leak check → compose build + smoke → Playwright (from M5 on).
- infrastructure/scripts/smoke.sh: compose up --wait, curl health through nginx, WS handshake through nginx, assert no published DB/Redis ports, assert non-root uid in each container, SIGTERM api, then confirm a clean exit within the timeout.
- **Accept:** all root commands pass; smoke passes; the Socket.IO WebSocket transport works under Bun through nginx.
- **Codex review #1 (medium).**

### M2 — Authentication

- Better Auth config (username plugin, Prisma adapter, Redis secondaryStorage, rateLimit, cookies, trustedOrigins, registration hook, display-name/username validators). Fastify mount. requireSession preHandler. GET /api/me. PATCH /api/me (display name). Socket auth middleware and session-revocation disconnects.
- Tests (integration): sign-up/in/out; each registration mode; invalid, expired and revoked sessions → 401 / socket connect_error; foreign Origin rejected (HTTP + WS); rate limit triggers; validation failures; client-supplied identity fields ignored.

### M3 — Multiplayer lobby

- RoomService (Postgres transactions + SELECT … FOR UPDATE on the room row + advisory user lock): create (owner auto-seated), join by code (private rooms need the code; public rooms show in the list), leave (ownership passes to the earliest joiner; an empty room closes), setReady, updateSettings (capacity ≥ current members, within the game's range), start (owner, all ready, min players, game available → creates a GameSession through the engine).
- PresenceService: socket counts per user, disconnectedAt bookkeeping, and a reconnect grace (ROOM_RECONNECT_GRACE_SEC, default 60) for WAITING rooms. IN_GAME seats are held. A sweeper (30s) removes expired members and closes idle/empty rooms (ROOM_IDLE_TIMEOUT_MIN).
- Socket rooms: room:{id}, user:{id}, lobby. Full room:state broadcast after each committed change.
- Tests: concurrent joins (e.g. 10 users → capacity 2: exactly 2 succeed, the rest get ROOM_FULL, seats unique); same user joining twice in parallel → one seat; join of a second room → ALREADY_IN_ROOM; non-owner start/settings → NOT_OWNER; start with unready players; reconnect restores the same seat; another user's socket cannot act on that seat; grace expiry removes the member; malformed payloads → VALIDATION_ERROR; missing ack is handled safely.
- **Codex review #2 (high):** M2 + M3.

### M4 — Shared game engine

- Engine types, GameRuntime, helpers, RNG, registry, the API GameService (persistence hooks, projection fan-out per socket, game:sync snapshots for reconnect), and the fixture game.
- Tests: RNG unbiasedness (rejection-sampling boundaries, chi-square sanity on shuffles, seeded determinism); fixture rules (full games under seeded RNG, scoring, teams, bidding, completion); runtime: stale version, duplicate actionId (in memory + DB unique), out-of-turn, illegal action, apply throwing leaves state unchanged, 50 parallel submits serialize to strictly increasing versions; projection isolation (a player view never contains other hands; the spectator sees none; checked by deep-scanning payloads); restart rehydration from a snapshot; socket-level hidden-info test with two clients.
- **Codex review #3 (high).**

### M5 — Frontend foundation (Turkish UI)

- Routes: / (landing), /giris, /kayit, /oyunlar (8 games with accurate "Yakında" badges), /lobi (public rooms + join by code), /oda/:code (seats, ready toggles, presence dots, owner controls, start, copy code, reconnect banner), /profil (display name, username, sign out).
- A typed socket client hook (auto-reconnect, room:sync on reconnect), an auth guard, and Turkish error mapping.
- Visual direction: dark-first tabletop (deep felt green/charcoal surfaces, warm cream text, a single brass accent), a restrained display serif plus a readable sans, flat surfaces, no gradients, motion only for state feedback, prefers-reduced-motion respected. WCAG AA contrast, keyboard navigation, visible focus, labelled forms, aria-live for presence/ready changes. Mobile-first responsive layout.

### M6 — Final integration

- Full bun test (unit + integration), lint, typecheck, production builds, engine-leak check, compose up + smoke.
- Playwright against the compose stack (ENABLE_TEST_GAMES in an e2e override): two contexts register → one creates a room → the other joins by code → both ready → presence updates → one goes offline and reconnects → the same seat is kept; unauthorized start by a non-owner; invalid inputs; fixture game started, with each browser seeing only its own hand.
- docs final pass (limitations, how to add a game).
- **Codex review #4 (high):** M5 + M6. Fix confirmed critical/high findings.

## Review protocol

- Before each review, update docs/REVIEW.md (milestone, base..target SHAs, paths, acceptance criteria, actual test output summary, targets, output format: severity / file:line / failure scenario / minimal fix, ≤700 words).
- Before the first review, ping-check gpt-6.2-sol. If it's unavailable, report a blocker; don't switch models.
- Command: \`codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="<medium|high>"' --sandbox read-only "Review the current milestone according to docs/REVIEW.md."\`
- Verify each finding independently before fixing. Allow at most 2 targeted follow-up rounds per checkpoint, then escalate whatever stays unresolved.

## Docs and memory files

AGENTS.md (engineering rules, commands, invariants pointer); CLAUDE.md (@AGENTS.md plus orchestration/review rules); together under ~1,500 tokens. docs/PLAN.md (this plan), ARCHITECTURE.md (modules, contracts, restart behavior, adding a game), DECISIONS.md (ADR-lite entries: TS 6, Biome, Prisma 7, single instance, username-only, open registration, Socket.IO on fastify.server), SECURITY.md, TASKS.md (checklist), HANDOFF.md (<400 words, updated at each milestone and before compaction), REVIEW.md.

## Git

Small Conventional Commits on feat/foundation. Push at the end of each milestone. Never force-push, never merge to main. No secrets, no .env.

## Verification (definition of done)

- \`docker compose up -d --wait\` brings up a healthy stack. smoke.sh passes.
- \`bun run lint && bun run typecheck && bun test && bun run test:integration && bun run build\` all pass, with real output recorded in REVIEW/HANDOFF.
- Playwright two-browser flow passes against compose: auth, join, ready, presence, reconnect, unauthorized actions, hidden-info isolation.
- Concurrency, duplicate-action and integrity tests pass. The engine-leak check passes.
- No unresolved critical/high Codex findings. Known limitations documented.
- Final report: summary, commit hashes, actual test results, startup commands, findings and fixes, limitations.
