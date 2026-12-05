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

### Follow-up round 1 (fixes in `764dc0e`)

Verify these fixes (diff `c13334b..764dc0e`):

1. Logout clears client state only after success (or a 401). Otherwise it shows a retryable error. `queryClient.clear()` runs on sign-out and session end.
2. `emitAck` refuses to send while disconnected, so nothing is buffered and flushed after a reconnect. Room commands (`leave`, `setReady`, `updateSettings`, `start`) carry `roomId`, verified after the room lock in `lockMembership`. Controls stay disabled until the room has resynced on the current connection. Integration test: "room commands addressed to a previous room are refused under the lock".
3. e2e and smoke default to a random compose project name and refuse an explicit name that already exists.
4. `SocketProvider` is keyed by user id. Late profile responses for another account are ignored.
5. Room acks and pushes go through one newer-version rule. Game sync replies are dropped when superseded by a newer sync or when a push for another session arrived meanwhile.
6. A seat lost after being seated shows an explicit "Tekrar otur" (sit again) state. Auto-join happens only on first visit via link.
7. Settings submit only fields that differ from the live snapshot. Untouched fields follow the snapshot.
8. e2e captures WebSocket frames and long-polling responses for both players from page creation. It asserts every observed `hand` belongs to its receiver and that no `hands`/`deck`/`state` keys appear.
9. Clipboard failure shows an alert with a selectable invite URL.

Results: lint, typecheck, build pass; `bun test` 116/0; `bun run test:integration` 71/0; `bun run test:e2e` 5/5; `bun run smoke` passed.
Report only remaining or newly introduced defects.

### Follow-up round 2 (fixes in `cfd6e38`, final round)

Verify these fixes (diff `764dc0e..cfd6e38`):

1. e2e and smoke refuse an explicit project that exists in `docker compose ls -a` or owns project-labelled volumes, and abort if either inventory command fails. Verified with a throwaway labelled volume: both scripts exit 1 and the volume is untouched.
2. `emitAck` drops any packet Socket.IO puts in `sendBuffer` (heartbeat-expired state) and rejects immediately.
3. `GameStateMessage.startedAt` (session start). The client applies pushes and sync replies through `newerGame`: same session by version, otherwise the newer session wins. A delayed message from an earlier game cannot replace a rematch.
4. `room:state` pushes for the target code that arrive while attaching are kept and merged with the sync/join ack by version.
5. Login and register cancel any in-flight `/api/me` before writing the new user.
6. `room:closed` with reason `left`/`expired`/`removed` leads to the explicit rejoin state.
7. Restoring a settings field to its live value removes it from the draft.
8. e2e awaits every polling body read (`response.finished()` then `text()`), fails on read errors, and ignores aborted requests.

Results: lint, typecheck pass; `bun test` 116/0; `bun run test:integration` 71/0; `bun run test:e2e` 5/5; `bun run smoke` passed.
Report only remaining or newly introduced defects of high or critical severity, plus medium ones in the changed lines.

### Checkpoint 4 outcome

Follow-up round 2 reported 1 high and 3 medium findings. All were verified and fixed in `898b682` without a further round (the limit was reached):

1. Test scripts also refuse unlabelled volumes named `<project>_*`. Verified with a throwaway `<project>_pgdata` volume: both scripts exit 1 and the volume is untouched.
2. A room closure received while a room page is still attaching leads to the explicit rejoin state, never an automatic join.
3. e2e reads polling bodies on `requestfinished`; failed or cancelled requests are ignored, so a read can't hang.
4. Game projections prefer the room snapshot's active `gameSessionId`; `startedAt` is only a fallback, so a clock rollback can't pin an old game.

Results: lint, typecheck, build plus leak scan pass; `bun test` 116/0; `bun run test:integration` 71/0; `bun run test:e2e` 5/5; `bun run smoke` passed.

## Phase 1 release gate (targeted, effort: high)

Targeted review of fixes that were never reviewed (they landed after the final rounds of checkpoints 3 and 4):

- Checkpoint 3 closure: `git diff 3637edb..9e61c80 -- apps/` (locked private emits holding `FOR SHARE` on recipient sessions, notifications after the ack serialized per game, per-recipient broadcast isolation, deterministic lock test).
- Checkpoint 4 closure plus a CI flake fix: `git diff a28e787..620d45d` (name-matched volume guard in `infrastructure/scripts/e2e.sh`/`smoke.sh`, no auto-rejoin after a room closure while attaching in `apps/web/src/pages/room.tsx`, active-session ordering of game state, `requestfinished`-based e2e capture, presence-write polling in `apps/api/test/lobby.int.test.ts`).

Also check that `docs/ARCHITECTURE.md` (sections Realtime and lobby, Web client) matches the actual reconnection and room rejoin behavior.

Report only **critical or high** defects in these changes (security, correctness, concurrency, data loss, test validity), plus documentation mismatches. Each finding: severity / file:line / failure scenario / minimal fix. At most 500 words. If there are none, say so.

### Release gate outcome

Codex reported 3 high findings and 1 documentation mismatch, with no critical findings. All were verified and fixed:

1. `smoke.sh` no longer accepts free-form compose arguments (`SMOKE_COMPOSE_EXTRA`), which could override the guarded project name before `down -v`.
2. The `game:sync` reply is sent under a `FOR SHARE` check of the caller's session (`realtime.replyPrivately`, binder option `privateReply`). A session revoked while the reply is built gets UNAUTHENTICATED and is disconnected. Test: "a game:sync reply is withheld if the session is revoked while the reply is pending".
3. `game:sync` prefers the room's active session over creation time. Test: "game:sync returns the active rematch even if an older game has a later creation time".
4. `docs/ARCHITECTURE.md` now documents per-page-load auto-join, closure versus lost-seat handling, and the equal-version and session-first ordering rules.

A mutation check confirmed both new tests fail without the fixes. Results: lint and typecheck pass; build and leak scan pass; `bun test` 116/0; `bun run test:integration` 73/0; `bun run smoke` passed; `bun run test:e2e` 5/5.
