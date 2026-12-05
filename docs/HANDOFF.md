# Handoff

**Status (2026-12-05):** M1–M3 implemented. Next: Codex review #2 (auth + lobby, high), then M4 game engine.

**Resume:** read `docs/PLAN.md` (approved plan), `docs/TASKS.md` (checklist) and this file. Don't replan.

**Local setup:** `.env` (gitignored) holds dev values. `bun run services` starts Postgres (127.0.0.1:55432) and Redis (127.0.0.1:56379); ports differ from defaults because another local stack uses 5432/6379. Integration tests use `TEST_DATABASE_URL` (`magdurlar_test`) and Redis db 15; `bun run test:integration` creates and migrates the test database.

**Verified so far:** lint, typecheck, 62 unit tests, 52 integration tests, smoke (11 checks), dev compose with hot reload.

**Notes:**

- Better Auth runs as a library behind first-party routes; its HTTP handler is not mounted.
- `GameLauncher` is currently `CatalogOnlyLauncher` (nothing startable). M4 replaces it with the registry-backed game service.
- Codex model gpt-6.2-sol is available (verified 2026-12-05).

**Blockers:** none.
