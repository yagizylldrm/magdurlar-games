# Engineering rules — Mağdurlar Games

Self-hosted multiplayer Turkish tabletop platform. UI text is Turkish; code, comments and docs are English.

## Commands (repo root)

- `bun install` installs workspaces (commit `bun.lock`)
- `bun run dev` runs the dev stack (Docker Compose + hot reload)
- `bun run lint`, `bun run format`, `bun run typecheck`, `bun run build`
- `bun test` runs unit tests; `bun run test:integration` needs Postgres + Redis (`bun run services`)
- `bun run test:e2e` runs Playwright against the compose stack; `bun run smoke` runs infra smoke tests

## Rules

- Bun workspaces, TypeScript strict. Never use `any`; validate untrusted input with Zod.
- Modular monolith: `apps/api` is the composition root. Game rules (`packages/game-engine`, `games/*`) stay pure: no I/O, no transport.
- `apps/web` must never import `@magdurlar/game-engine` or `games/*`. Shared types belong in `@magdurlar/shared`.
- Identity comes only from the server session. Never trust client-sent user, seat or owner fields.
- Clients receive only per-player or spectator projections. Raw game state never leaves the API.
- Security invariants live in `docs/SECURITY.md` and must hold for every change.
- Red-green-refactor where practical. Run targeted tests while iterating and the full suite at milestone boundaries.
- Never claim a test passed without running it. Never commit secrets or `.env` files.
- Conventional Commits, small commits on feature branches. No force-push, no direct merges to `main`.

## Docs

Architecture: `docs/ARCHITECTURE.md` · Decisions: `docs/DECISIONS.md` · Tasks: `docs/TASKS.md` · Progress: `docs/HANDOFF.md`
