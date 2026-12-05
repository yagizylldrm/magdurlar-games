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
