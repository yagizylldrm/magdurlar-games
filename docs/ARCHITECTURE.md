# Architecture

Bun workspace monorepo, modular monolith. See `docs/DECISIONS.md` for why.

```
apps/web             React SPA (Vite, Tailwind, shadcn-style components). Talks to /api and /socket.io only.
apps/api             Composition root: Fastify HTTP, Better Auth, Socket.IO, lobby and game services.
packages/shared      Zod schemas, socket event contracts, error codes, game catalog. Safe for browser and server.
packages/game-engine Pure game runtime: definitions, RNG, turn/round/team/bidding helpers. Server-only.
packages/database    Prisma schema, migrations, generated client, client factory. Server-only.
packages/config      Shared tsconfig presets.
games/fixture        Test-only game used to validate the engine. Never registered in production.
games/<pkg>          Production games (pisti, satranc, tavla, dama, okey, batak), registered via production-games.ts.
infrastructure       Dockerfiles, nginx templates, smoke and leak-check scripts.
e2e                  Playwright specs against the compose stack.
```

## Runtime topology

```
Cloudflare Tunnel → 127.0.0.1:HTTP_PORT → nginx ─┬─ /            static SPA (prod) | Vite + HMR (dev)
                                                 ├─ /api/*       → api:3000 (Fastify)
                                                 └─ /socket.io/* → api:3000 (Socket.IO, WebSocket upgrade)
api ── internal network ── postgres (source of truth), redis (rate limits, auth secondary storage)
migrate: one-shot `prisma migrate deploy` that api waits for.
```

## API lifecycle

- `src/env.ts` validates configuration with Zod and fails fast.
- `src/app.ts` (`createAppServer`) builds Fastify, plugins, routes and realtime from injected dependencies (Prisma, Redis). Integration tests use the same factory.
- `src/main.ts` wires real dependencies. On SIGTERM/SIGINT it closes sockets, then HTTP, Prisma and Redis, with a 10 s hard cap. `/api/health/ready` returns 503 while shutting down.
- Health: `/api/health/live` (process) and `/api/health/ready` (DB + Redis, 2 s timeouts).

## Authentication (apps/api/src/auth)

- Better Auth is used as a library only: its HTTP handler is **not** mounted. First-party routes call `auth.api.*` and forward `Set-Cookie`:
  `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET|PATCH /api/me`, `POST /api/me/password`, `GET /api/config`.
- `SessionResolver` turns request/handshake headers into an `AuthContext` (`userId`, `sessionId`, `expiresAt`, profile). `requireSession` is the Fastify preHandler.
- Sessions: Postgres (truth) plus Redis secondary storage. No cookie cache, so revocation is immediate for HTTP. Sockets are re-validated every 60 s and dropped on sign-out or password change.
- HTTP errors: `{ error: { code, message, details? } }` with `ErrorCode` from `@magdurlar/shared`. Messages are Turkish and user-safe.

## Realtime and lobby (apps/api/src/realtime, apps/api/src/lobby)

- Handshake: same-origin check (`realtime/origin.ts`), then session middleware. Each socket joins `user:<id>` and `session:<id>`, plus `room:<id>` while seated and `lobby` while browsing.
- `createEventBinder` wraps every client event: requires an ack, checks session expiry, applies a per-user token bucket, parses with the event's strict Zod schema, and maps `DomainError` to `{ ok:false, error }` acks. Identity is always `socket.data.userId`.
- Events (see `packages/shared/src/socket.ts`): `room:create|join|leave|setReady|updateSettings|start|sync`, `lobby:subscribe|unsubscribe`, `game:action|sync`. Server pushes `room:state` (full snapshot + version), `room:closed`, `lobby:rooms`, `game:state`, `session:ended`.
- `RoomService`: every mutation is one transaction that row-locks the room (`SELECT … FOR UPDATE`) and re-verifies membership under the lock. `room_member.userId` is unique (one seat per user, globally) and `(roomId, seat)` is unique. Membership rows exist only while seated; closing a room deletes them and clears its code.
- Lifecycle: `WAITING → IN_GAME → WAITING` (game finished or aborted) `→ CLOSED` (last member left or idle with nobody connected). A leave during a game aborts the game (Phase 1 rule). The owner leaving transfers ownership to the earliest joiner.
- Presence: per-user serialized (`KeyedQueue`) and evaluated against live sockets. On disconnect, `disconnectedAt` is set. The deadline is `disconnectedAt + ROOM_RECONNECT_GRACE_SEC` (default 300), and never sooner than 30 s after boot (`lobby/presence-policy.ts`). The sweeper runs every 5 s, so cleanup acts up to about 5 s after the deadline (longer only if a sweep itself is slow). The deadline is when a seat becomes eligible for removal, not an instant cutoff: a player who has successfully reconnected before cleanup reaches the room keeps the seat, and a game is never aborted for them. When cleanup does act, `WAITING` members are removed (ownership moves, an empty room closes). An expired player of an `IN_GAME` room aborts the game without a result (`disconnect_timeout`) and closes the room. Members recorded as online with no socket are marked disconnected first.
- Restart: on boot only members recorded as online get `disconnectedAt = now`; absent members keep their timestamp, so restarts never extend an abandoned seat. Reconnecting sockets re-bind to their existing seat via `room:sync`.
- `GameLauncher` (`games/launcher.ts`) is the seam to the game layer. The lobby calls `start`/`abortActive` inside its room-locked transaction, so room status and game sessions change atomically.

## Game engine (packages/game-engine)

Pure TypeScript with no I/O. A game is a `GameDefinition` (`src/types.ts`):

| Member                                                        | Purpose                                                              |
| ------------------------------------------------------------- | -------------------------------------------------------------------- |
| `id`, `minPlayers`, `maxPlayers`, `meta?`                     | identity and limits (`meta` only for games outside `GAME_CATALOG`)   |
| `configSchema`, `actionSchema`                                | Zod schemas for rule options and player actions (use strict objects) |
| `checkSeats?`, `assignTeams?`                                 | config-dependent seat rules, team layout (`oppositePartners`)        |
| `setup({ seats, config, rng })`                               | initial state (must be JSON-serializable)                            |
| `activeSeats(state)`                                          | who may act now (turns, simultaneous phases)                         |
| `validate(state, seat, action)`                               | rule check → `ALLOWED` / `reject(code, message)`                     |
| `apply(state, seat, action, { rng })`                         | transition on a private copy, plus `EngineEvent`s for history        |
| `outcome(state)`                                              | `GameOutcome` once complete (winners, seat and team scores)          |
| `projectForPlayer(state, seat)`, `projectForSpectator(state)` | the only data that reaches clients                                   |

Helpers (`src/helpers.ts`): `nextSeat`/`rotation` (turns), `oppositePartners`/`teamTotals`/`leaders` (teams, scoring), `createAuction`/`validateBid`/`applyBid` (bidding).

**RNG** (`src/rng.ts`): `CryptoRng` (Web Crypto + rejection sampling, unbiased) in production. `SeededRng` (sfc32) for tests. `assertProductionRng` refuses non-crypto RNGs when `NODE_ENV=production`.

**GameRuntime** (`src/runtime.ts`): one per active session. `submit(seat, { actionId, expectedVersion, action })` runs strictly one at a time:
seat check → duplicate `actionId` (last 512 in memory) → version check → action schema → `activeSeats` → `validate` → `apply` on a JSON clone → `persistence.commit` → swap in the new state. Any failure leaves state and version unchanged. A `StaleStateError` from persistence marks the runtime stale so the service reloads it.

## Game service (apps/api/src/games)

- `GameService` implements the lobby's `GameLauncher`. `start` runs inside the lobby's room-locked transaction: it validates config and seats, maps room seats to contiguous game seats (stored in `game_session.players`), calls `setup`, and writes the session plus a version-0 `game_started` event.
- Actions (`game:action`): identity → membership → active session → seat from stored players (never from the client) → runtime. Each commit is one transaction: lock room (same order as the lobby: room → session), `UPDATE game_session … WHERE version = previous AND status = ACTIVE`, insert `game_event` (unique `(session, version)` and `(session, actor, actionId)`), and on completion reset the room to `WAITING`.
- Broadcast: after each accepted action, every seated player gets `game:state` with **their own projection** on their private `user:<id>` channel. Raw state and `game_event` payloads are never sent.
- `game:sync` returns the caller's current projection (reconnect snapshot): the room's active session if there is one, otherwise the latest session by creation time (also after completion or abort). The reply is sent only while the caller's session row is held under `FOR SHARE` (`realtime.replyPrivately`), like private pushes.
- Registry: production games go in `productionGames` in `app.ts`. `games/fixture` is registered only with `ENABLE_TEST_GAMES=true`, which env validation refuses in production.

## Persistence and restart behavior

- Every accepted action is persisted (state snapshot + history event) **before** it is broadcast. Nothing game-related exists only in memory.
- On restart, runtimes are rebuilt lazily from the latest snapshot on the first `game:action`/`game:sync`. Recent action ids are reloaded from history, and the DB unique constraint catches older duplicates. Randomness already drawn is part of the snapshot, so no RNG state is persisted.
- Lobby: on boot online members get `disconnectedAt = now` and rooms `lastActivityAt = now`. The 30-minute idle closure remains as a backstop and never closes a room with a connected member.
- A player leaving an `IN_GAME` room aborts the game (Phase 1 rule; a later phase may add substitutes or bots).

## Adding a production game (Phase 2)

Phase 2 seams (D13) let a game be added without editing shared files. The full process and the per-game specifications are in `docs/phase2/`.

1. **Rules:** `games/<pkg>/` (package `@magdurlar/game-<pkg>`) exports its `defineGame(...)` definitions and `registration: readonly AnyGameDefinition[]`. `apps/api/src/games/production-games.ts` registers every package's `registration`. Ids and player limits must match `GAME_CATALOG`, which `apps/api/test/production-games.test.ts` checks. Rules depend only on `@magdurlar/game-engine`, `@magdurlar/shared` and `zod`.
2. **State:** keep it JSON-serializable. Put every hidden item (hands, tile racks, draw piles) only behind `projectForPlayer`.
3. **Contracts:** view, action and config types live in `packages/shared/src/games/<pkg>.ts` (imported as `@magdurlar/shared/games/<pkg>`). The projections return these types, and the board imports them.
4. **Board:** `apps/web/src/games/<pkg>/board.tsx` (default export, `BoardProps`) and optionally `options.tsx` (`OptionsProps`). `apps/web/src/games/{boards,options}.ts` load them lazily by catalog id. The room page renders the board for `message.gameId`, and the lobby sends the options value as `gameConfig`.
5. **Tests** (see `games/fixture/test` and `docs/phase2/PLAN.md` §5.0):
   - bounded, seeded playouts with invariants;
   - every rule;
   - outcome;
   - the **non-interference test** (permuting hidden information must not change any other player's or spectator's view);
   - API integration through `apps/api/test/helpers/game-flow.ts` (`assertPrivateDelivery`);
   - e2e through `e2e/helpers.ts` (`ownGameMessages`).
6. **New package directory:** the integration agent adds its Dockerfile `COPY` lines, the `compose.dev.yaml` mount, the Biome restrictions and the `production-games.ts` import.

## Web client (apps/web)

- Routes: `/` landing, `/giris`, `/kayit`, and signed-in `/oyunlar`, `/lobi`, `/oda/:code`, `/profil` (lazy chunks behind `RequireAuth`, which opens the single Socket.IO connection).
- `lib/api.ts` (fetch, same-origin cookies) and `lib/socket.tsx` (`emitAck` → resolved data or `AppError`; `useSocketEvent`). Error codes map to Turkish text in `lib/errors.ts`.
- Room page: on every (re)connect it calls `room:sync` and re-binds to the existing seat; the server holds the seat through the reconnect grace. A page that was in a running game and finds its seat gone after reconnecting shows the timeout closure notice. It auto-joins by code only on the first attach of a page load (opening or reloading an invite link) and only if the account holds no seat. If the seat was lost later in the same page load (left in another tab, grace expired, removed), or a `room:closed` arrived while attaching, the page shows an explicit "Tekrar otur" (sit again) action and never rejoins automatically. `room:closed` for a room that really closed (idle, finished) shows a closure notice instead. A seat in a different room shows that room instead. It then calls `game:sync`. `room:state` updates (pushes and acks) are applied if their version is at least the current one. `game:state` pushes and sync replies compare session first: within one session the higher or equal version wins; across sessions the room snapshot's active `gameSessionId` wins, and only without one does the later `startedAt`. Game actions send `gameSessionId`, a fresh `actionId` and `expectedVersion`; STALE_VERSION triggers a resync.
- Game boards render the projection only. They are lazy chunks selected by `message.gameId` (`src/games/boards.ts`) and type their views from `@magdurlar/shared/games/*`, because the web app never imports game packages. The fixture table remains the fallback for the test game.
- Design: dark felt surfaces, cream text, one brass accent, Fraunces for headings and Inter for body text, flat surfaces, motion only for state feedback, and `prefers-reduced-motion` respected. Every form control is labelled, errors use `role="alert"`, and seat changes are announced politely.

## Production games (Phase 2)

Eight games ship from six packages, registered in `apps/api/src/games/production-games.ts` (`pisti`, `satranc`, `tavla`, `dama`, `okey` → Okey + 101 Okey, `batak` → İhaleli + Eşli Batak). Boards and option forms are lazy chunks in `apps/web/src/games/{boards,options}.ts`; shared Batak and card view types live in `packages/shared/src/games`. The catalog (`packages/shared/src/catalog.ts`) carries optional `seatCounts` for games that cannot use every capacity in their range (Pişti: 2 or 4). Delivery of `game:state` is retried three times with backoff. Isolated Docker runs (e2e, smoke, worktree dev) use fixed 10.93.0.0/16 subnets and the cross-worktree heavy-run lock. Rule variants: DECISIONS D14. Review records: `docs/reviews/`.

## Known limitations

- Single API instance by design: Socket.IO has no Redis adapter, and game runtimes live in one process. Correctness still holds if a second instance starts (row locks, version checks), but realtime fan-out would be split.
- A player leaving an `IN_GAME` room aborts the game for everyone (no substitutes or bots yet).
- All eight games are registered. The test fixture game is available only with `ENABLE_TEST_GAMES` outside production.
- A failed `game:state` delivery beyond three attempts is not covered by an automated test (the player recovers on the next reconnect or `game:sync`).
- Satranç draws are automatic (threefold repetition, fifty moves, insufficient material) or by agreement via draw offers (`offerDraw`/`respondDraw`); there are no FIDE-style draw claims. Tavla has no doubling cube; Batak has no redeal for weak hands. See DECISIONS D14.
- Spectators: `projectForSpectator` exists in the engine, but rooms have no spectator seats or UI yet.
- Accounts are username-only: no email, so no password reset by email. An operator resets passwords directly in the database.
- The client bundle's entry chunk is about 170 kB gzip (React, router, query, zod). Signed-in pages load lazily.
