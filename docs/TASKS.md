# Phase 1 tasks

## M1 — Repository and infrastructure

- [x] Workspaces, TS 6 strict presets, Biome, root scripts, bun.lock
- [x] Prisma schema + initial migration (auth, lobby, game tables)
- [x] API skeleton: env validation, health, logging, graceful shutdown, Socket.IO attach
- [x] Web skeleton (Vite, React, Tailwind, self-hosted fonts)
- [x] Dockerfiles (api, web/nginx), compose prod + dev override (hot reload verified)
- [x] Smoke script (health, proxy, WS upgrade, isolation, non-root, SIGTERM)
- [x] CI workflow, engine-leak check
- [ ] Codex review #1

## M2 — Authentication

- [ ] Better Auth (username plugin, Prisma adapter, Redis secondary storage, cookies, origins)
- [ ] /api/register (policy, validation, rate limit), allow-listed auth routes, /api/me
- [ ] Socket auth + revocation; integration tests

## M3 — Lobby

- [ ] RoomService (create/join/leave/ready/settings/start) with locking
- [ ] Presence, reconnect grace, sweeper; typed socket handlers
- [ ] Concurrency and authorization tests; Codex review #2

## M4 — Game engine

- [ ] Engine types, runtime, RNG, helpers, registry, fixture game
- [ ] API GameService (persistence, projections, sync, restart rehydration)
- [ ] Integrity, isolation, RNG tests; Codex review #3

## M5 — Frontend

- [ ] Landing, auth, games dashboard, lobby, room, profile (Turkish, responsive, accessible)

## M6 — Integration

- [ ] Full suite, builds, compose, Playwright two-browser flows; Codex review #4; final report
