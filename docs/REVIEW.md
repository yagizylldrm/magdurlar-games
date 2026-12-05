# Review scope

Reviewer: Codex. Read this file, inspect `git diff <base>..<target>` and the surrounding code you need. **Do not modify files.**

## Output format

- Findings only, most severe first. Each finding: **severity** (critical/high/medium/low), **file:line**, a **concrete failure scenario**, and a **minimal fix**.
- Prioritize actionable defects (security, correctness, concurrency, data loss, missing tests) over style.
- Stay under ~700 words unless an important finding needs more. If there are no findings in a category, say so in one line.

## Checkpoint 1 — M1 repository and infrastructure (effort: medium)

- Base: `d0c9a43` Target: `2e38381` (branch `feat/foundation`)
- Paths: `compose.yaml`, `compose.dev.yaml`, `infrastructure/**`, `.github/workflows/ci.yml`, `apps/api/src/**`, `packages/database/**`, `packages/shared/src/**`, `biome.json`, root `package.json`.

### Acceptance criteria

- Workspaces, strict TS, lint, format, CI. Lockfile committed.
- Prod and dev compose: web/nginx, api, migrate, postgres, redis; health checks, persistent volumes, graceful shutdown, dev hot reload.
- Same-origin HTTP/API/WebSocket through nginx. Postgres/Redis private. Non-root containers. `.env.example` has no secrets.
- Root dev/test/lint/typecheck/build commands. Infrastructure smoke test.

### Actual results (local, macOS arm64, Docker 29.10)

- `bun run lint`: pass (57 files). `bun run typecheck`: pass (7 workspaces). `bun test`: 43 pass / 0 fail.
- `bun run build`: web build OK; engine-leak check passes.
- `bun run smoke`: all 10 checks pass (health, API readiness through nginx, CSP + SPA fallback, WS 101 through nginx, foreign-origin WS rejected, no published DB/Redis ports, edge network cannot resolve postgres, non-root uids, SIGTERM exit 0 with graceful log).
- Dev compose: stack healthy at :8080, Vite HMR client served, API restarts on file change.
- CI workflow not yet observed on GitHub (branch just pushed).

### Review targets

1. Compose/network design: `internal: true` network, read-only rootfs + tmpfs, `depends_on` conditions, migrate one-shot, volume paths (Postgres 18 layout).
2. nginx: real-IP trust (`set_real_ip_from 0.0.0.0/0` justified by loopback binding), header overwrites, WS proxy, CSP, SPA caching.
3. Graceful shutdown ordering in `apps/api/src/main.ts` / `app.ts` / `realtime/server.ts`.
4. Env validation gaps (`apps/api/src/env.ts`), Socket.IO origin check (`allowRequest`).
5. Dockerfiles: layer/install correctness with `--filter`, prod image contents, anything that would break on x86_64 Linux (production host).
6. Prisma schema: constraints supporting later invariants (one seat per user, unique seat per room, unique event version/actionId).
