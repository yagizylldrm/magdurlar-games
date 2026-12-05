# Handoff

**Status (2026-12-06):** Phase 1 is merged on `main` (4fb77de). Phase 2 is approved (`docs/phase2/PLAN.md`). **P0 (integration seams) is complete on `feat/phase2-integration`** (worktree `~/Coding_Stuff/mg-integration`). The game tracks have not started: the worktrees exist, are clean, and still point at 4fb77de until each worker fast-forwards at CP0.

**Resume:** read `docs/phase2/PLAN.md`, `docs/phase2/INTEGRATION.md`, `docs/TASKS.md` and this file. Each worker follows only `docs/phase2/tracks/<X>-<pkg>.md`.

**Worktrees:**

| Worktree         | Branch                                           |
| ---------------- | ------------------------------------------------ |
| `mg-integration` | `feat/phase2-integration`                        |
| `mg-pisti`       | `feat/game-pisti`                                |
| `mg-chess`       | `feat/game-chess`                                |
| `mg-backgammon`  | `feat/game-backgammon`                           |
| `mg-draughts`    | `feat/game-draughts`                             |
| `mg-okey`        | `feat/game-okey`                                 |
| `mg-batak`       | not yet; created at CP1 by the integration agent |

**Local setup:**

- Main checkout: `.env` (gitignored) holds dev values. `bun run dev` serves on :8080, and `bun run services` starts Postgres 55432 and Redis 56379.
- Phase 2 worktrees: `bun run worktree:env <key>` generates their own `.env`/`.env.isolation` (PLAN §7). The integration worktree uses key `int` (project `mg-int`: 55440/56380/8090; e2e :18190; smoke :18290).

**Verified for P0 (local, in mg-integration with the mg-int isolation):**

- lint and typecheck pass;
- `bun test`: 144 pass, 0 fail;
- `bun run test:integration`: 75 pass, 0 fail;
- `bun run build` plus the leak check pass, and a negative Vite guard probe (a relative engine import) fails the build as intended;
- `bun run test:e2e`: 5/5 on project `mg-int-e2e-*`;
- `bun run smoke` passes on project `mg-int-smoke-*`;
- the isolation preflight rejects the main project name, existing projects, busy ports and overlapping subnets;
- the main `magdurlar` stack was not touched.

**Notes:**

- Since CP1, isolated stacks use fixed subnets in 10.93.0.0/16 (`lib/subnets.ts`; docs/phase2/PLAN.md §7 "Networks"). The main stack's edge network is actually 172.26.0.0/16, not the 172.31.89.0/24 compose default.
- `platform.e2e.ts` derives the "Yakında" expectations from `/api/games`, so it stays valid as games are registered.

**Blockers:** none. Next: launch the tracks (CP0), with A1 reporting first for CP1.
