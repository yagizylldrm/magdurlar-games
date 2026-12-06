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

## Phase 2 CP3 final integration review (effort: high, targeted)

- Base: `4fb77de` (main) Target: HEAD of `feat/phase2-integration` (all eight games plus CP1 shared fixes c6afe5f and the Batak merge). Do not re-review each track; each already passed its own Codex review (see `docs/reviews/*.md`).
- Focus on cross-game integration defects and unresolved risks: auth and session authorization; room membership and seat isolation; hidden cards/tiles in every game (Pişti, Okey, 101, both Batak, Tavla/Dama/Satranç have none); state transitions, concurrency and duplicate actions; completion, scoring, rematch; reconnection and restart recovery; production registry (`apps/api/src/games/production-games.ts`, `env.ts`, fixture exclusion) and frontend routing (`apps/web/src/games/{boards,options}.ts`); server-only code separation; Docker isolation, destructive cleanup safety, heavy-run lock (`infrastructure/scripts`, `compose*.yaml`); production config and deployment readiness (`.env.example`, `compose.yaml`, nginx).
- Include the final Batak fixes (`games/batak`, `apps/web/src/games/batak`) only for cross-game interaction.
- Report only critical/high/medium defects with a concrete failure scenario and minimal fix, verified against code. Do not modify files.

## Phase 2 CP3 follow-up (effort: high, targeted)

- Diff: `git diff 106a400^ 106a400` ONLY (the six CP3 fixes). Do not review anything else.
- Check each fix for correctness, regressions and bypasses: compose-dev.sh `-p` pinning; heavy-lock `lock_age_sec` reaping (macOS and Linux stat); `COMPOSE_ISOLATION_UNSET` (does unsetting any key break e2e/smoke env-file interpolation?); realtime `close()` without disconnectSockets; `broadcast` delivery retry (duplicates, ordering, blocking the action path); `seatCounts` / `capacityAllowed` (create, updateSettings, UI).
- Report only critical/high defects with a concrete failure scenario and minimal fix. Do not modify files.
