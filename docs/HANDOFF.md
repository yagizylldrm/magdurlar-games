# Handoff

**Status (2026-12-06):** Phase 1 (M1–M6) is complete on `feat/foundation`. All four Codex checkpoints and the release-gate review are done, and every finding from them is fixed (see `docs/REVIEW.md`). A PR against `main` is open and awaits operator review; it has not been merged or deployed. Phase 2 (production games) needs operator approval before it starts.

**Resume:** read `docs/PLAN.md`, `docs/TASKS.md` and this file. Known limitations are in `docs/ARCHITECTURE.md`, and how to add a game is described there too.

**Local setup:** `.env` (gitignored) holds dev values. `bun run dev` runs the hot-reload stack on :8080. `bun run services` starts only Postgres (127.0.0.1:55432) and Redis (127.0.0.1:56379); these are non-default ports because another local stack uses 5432/6379. Integration tests use `magdurlar_test` and Redis db 15.

**Verified (local, final):** lint; typecheck (workspaces + e2e); build plus engine-leak scan; `bun test` 116/0; `bun run test:integration` 73/0; `bun run test:e2e` 5/5 (isolated prod-image stack); `bun run smoke` passed. CI runs all of these, including e2e after smoke.

**Notes:**

- Better Auth runs as a library behind first-party routes.
- e2e and smoke create a randomly named compose project and refuse existing names or volumes.
- Playwright Chromium is installed in the user cache (`~/Library/Caches/ms-playwright`).

**Blockers:** none. Awaiting Phase 2 approval.
