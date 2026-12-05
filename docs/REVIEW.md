# Review scope

Reviewer: Codex. Read this file, inspect `git diff <base>..<target>` and the surrounding code you need. **Do not modify files.**

## Output format

- Findings only, most severe first. Each finding: **severity** (critical/high/medium/low), **file:line**, a **concrete failure scenario**, and a **minimal fix**.
- Prioritize actionable defects (security, correctness, concurrency, data loss, missing tests) over style.
- Stay under ~700 words unless an important finding needs more. If there are no findings in a category, say so in one line.

## Checkpoint 4 — M5 frontend + M6 integration (effort: high)

- Base: `9e61c80` Target: `c13334b` plus the docs commit that adds this scope (branch `feat/foundation`)
- Paths: `apps/web/src/**`, `e2e/**`, `playwright.config.ts`, `infrastructure/scripts/e2e.sh`, `.github/workflows/ci.yml`, `packages/shared/src/game.ts` (`players` in `GameStateMessage`), `apps/api/src/games/game-service.ts` (players in messages). Design: `docs/ARCHITECTURE.md` (Web client), `docs/SECURITY.md` (Web client).

### Acceptance criteria

- Turkish UI: landing, sign-in/sign-up (registration modes), games dashboard with all 8 games and accurate availability, lobby browser, room creation and waiting area (seats, presence, ready, owner controls, start, copy code, reconnect banner), profile. Dark-first tabletop aesthetic, accessible (labels, focus, live regions, reduced motion), responsive.
- `apps/web` never imports the engine or games (Biome rule plus bundle scan). The client never sends identity, seat or owner fields.
- M6: full suite, builds, compose smoke, two-browser Playwright (auth, join, ready, presence, reconnect to the same seat, owner-only controls, invalid input, a full fixture game with hidden-info isolation checked on WebSocket frames).

### Actual results (local)

- `bun run lint` pass; `bun run typecheck` (all workspaces + e2e) pass; `bun run build` pass (engine-leak scan: 7 files).
- `bun test` 116/0; `bun run test:integration` 70/0; `bun run smoke` 12/12 checks; `bun run test:e2e` 5/5 (isolated prod-image stack with `NODE_ENV=test`, `ENABLE_TEST_GAMES=true`).
- GitHub CI green through `2d18264`; the e2e job is added in `c13334b`.

### Review targets

1. Client security: redirect handling (`safeNextPath`), session-ended and auth-failure handling, any path that could leak data across users after sign-out/sign-in in the same tab (query cache, socket reuse, room/game state).
2. Realtime correctness in `pages/room.tsx`/`lib/socket.tsx`: reconnect resync, version ordering of `room:state`/`game:state`, auto-join by URL (could visiting a link join unexpectedly?), duplicate-action ids, stale handling, effects under StrictMode.
3. Accessibility and Turkish UX defects that block use (keyboard traps, unlabeled controls, missing announcements).
4. e2e robustness: flakiness sources, whether assertions really prove hidden-info isolation, and the CI wiring.
5. The `players` addition to `GameStateMessage`: public seating only, no private data.
6. Missing tests for the above.

Report format: severity / file:line / failure scenario / minimal fix, at most 700 words.
