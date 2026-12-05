# Phase 1 tasks

## M1 — Repository and infrastructure

- [x] Workspaces, TS 6 strict presets, Biome, root scripts, bun.lock
- [x] Prisma schema + initial migration (auth, lobby, game tables)
- [x] API skeleton: env validation, health, logging, graceful shutdown, Socket.IO attach
- [x] Web skeleton (Vite, React, Tailwind, self-hosted fonts)
- [x] Dockerfiles (api, web/nginx), compose prod + dev override (hot reload verified)
- [x] Smoke script (health, proxy, WS upgrade, isolation, non-root, SIGTERM)
- [x] CI workflow, engine-leak check
- [x] Codex review #1 (7 findings: 2 high, 4 medium, 1 low; all fixed)

## M2 — Authentication

- [x] Better Auth (username plugin, Prisma adapter, Redis secondary storage, cookies, origins)
- [x] /api/register|login|logout|me|me/password (policy, validation, rate limits)
- [x] Socket auth + revocation; integration tests (27)

## M3 — Lobby

- [x] RoomService (create/join/leave/ready/settings/start) with locking
- [x] Presence, reconnect grace, sweeper; typed socket handlers
- [x] Concurrency and authorization tests (25)
- [x] Codex review #2 (9 findings: 2 high, 6 medium, 1 low → fixed; follow-up round: 1 high (test safety), 3 medium, 1 low → fixed)

## M4 — Game engine

- [x] Engine types, runtime, RNG, helpers, registry, fixture game
- [x] API GameService (persistence, projections, sync, restart rehydration)
- [x] Integrity, isolation, RNG tests (engine 32, fixture 12, API games 8)
- [x] Codex review #3 (+2 follow-up rounds, all findings fixed)

## M5 — Frontend

- [x] Landing, auth, games dashboard, lobby, room, profile (Turkish, responsive, accessible)
- [x] Typed socket layer (acks, reconnect resync), session-ended handling, Turkish error mapping
- [x] Test-only fixture table (each player sees only their own hand); route-level code splitting

## M6 — Integration

- [x] Full suite, builds, compose smoke, Playwright two-browser flows (CI runs e2e after smoke)
- [x] Codex review #4 (+2 follow-up rounds, all findings fixed); final report
- [x] Release gate: targeted Codex review of the unreviewed checkpoint 3/4 fixes (3 high + 1 docs finding, all fixed); PR to `main`
