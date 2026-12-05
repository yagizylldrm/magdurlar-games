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
- Presence: per-user serialized (`KeyedQueue`) and evaluated against live sockets. On disconnect, `disconnectedAt` is set. Members of `WAITING` rooms are removed after `ROOM_RECONNECT_GRACE_SEC`; `IN_GAME` seats are held. The sweeper runs every 15 s.
- Restart: on boot every member gets `disconnectedAt = now` (a fresh grace period). Reconnecting sockets re-bind to their existing seat via `room:sync`.
- `GameLauncher` (`games/launcher.ts`) is the seam to the game layer. The lobby calls `start`/`abortActive` inside its room-locked transaction, so room status and game sessions change atomically.
