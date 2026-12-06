# Review scope

Reviewer: Codex. Read this file, inspect `git diff <base>..<target>` and the surrounding code you need. **Do not modify files.**

## Output format

- Findings only, most severe first. Each finding: **severity** (critical/high/medium/low), **file:line**, a **concrete failure scenario**, and a **minimal fix**.
- Prioritize actionable defects (security, correctness, concurrency, data loss, missing tests) over style.
- Stay under ~700 words unless an important finding needs more. If there are no findings in a category, say so in one line.

## Phase 2 CP1 shared changes (effort: high, targeted)

- Base: `e303d38` Target: `08e1ae0` (branch `feat/phase2-integration`). Focus ONLY on: Docker isolation, cleanup safety, heavy-test locking, production rate limits, completed-game state handling.
- Paths: `infrastructure/scripts/{e2e.sh,smoke.sh,worktree-env.sh,compose-dev.sh}`, `infrastructure/scripts/lib/*`, `compose*.yaml`, `apps/api/src/{env.ts,app.ts,auth/routes.ts}`, `apps/web/src/lib/game-session.ts`, `apps/web/src/pages/room.tsx`, related tests.
- Only report critical/high defects with a concrete failure scenario (e.g. cleanup removing another stack's resources, lock not released or bypassable, production able to raise the register limit, finished-game state leaking or acting on a stale session). Skip style and medium/low items.
- Do not modify files.
