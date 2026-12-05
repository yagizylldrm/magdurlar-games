# Handoff

**Status (2026-12-05):** M1–M4 are complete and reviewed. Codex checkpoint 3 had 8 findings in the initial round, 4 in follow-up 1 and 4 medium in follow-up 2; all were fixed and verified locally (follow-up rounds exhausted). Next: M5 Turkish frontend.

**Resume:** read `docs/PLAN.md` (approved plan), `docs/TASKS.md` (checklist) and this file. Don't replan.

**Local setup:** `.env` (gitignored) holds dev values. `bun run services` starts Postgres (127.0.0.1:55432) and Redis (127.0.0.1:56379). These differ from the default ports because another local stack uses 5432/6379. Integration tests use `TEST_DATABASE_URL` (`magdurlar_test`) and Redis db 15; `bun run test:integration` creates and migrates the test database.

**Verified so far:** lint, typecheck, build plus engine-leak check, 116 unit tests, 70 integration tests (3 consecutive green runs), smoke (11 checks, M1), dev compose with hot reload.

**Notes:**

- Better Auth runs as a library behind first-party routes; its HTTP handler is not mounted.
- `GameService` (apps/api/src/games) is the registry-backed launcher. The fixture game registers only with `ENABLE_TEST_GAMES=true` outside production.
- Game actions carry `gameSessionId`, `actionId` (uuid) and `expectedVersion`; `game:state` is a per-seat projection. The web client (M5) must send these and call `game:sync` on reconnect.
- Post-commit broadcasts run after the ack, serialized per game.

**Blockers:** none.
