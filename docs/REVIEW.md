# Review scope

Reviewer: Codex. Read this file, inspect `git diff <base>..<target>` and the surrounding code you need. **Do not modify files.**

## Output format

- Findings only, most severe first. Each finding: **severity** (critical/high/medium/low), **file:line**, a **concrete failure scenario**, and a **minimal fix**.
- Prioritize actionable defects (security, correctness, concurrency, data loss, missing tests) over style.
- Stay under ~700 words unless an important finding needs more. If there are no findings in a category, say so in one line.

## Checkpoint 3 — M4 shared game engine (effort: high)

- Base: `9bf43ca` Target: `6996e1c` (branch `feat/foundation`)
- Paths: `packages/game-engine/**`, `games/fixture/**`, `apps/api/src/games/**`, `apps/api/src/lobby/room-service.ts` (start/abort/finish seams), `apps/api/src/app.ts`, `apps/api/test/game.int.test.ts`, `packages/shared/src/{game,room}.ts`. Design: `docs/ARCHITECTURE.md` (Game engine, Game service, Persistence and restart).

### Acceptance criteria

- Reusable server-side abstractions: definitions with configurable rules, initial state, actions, validation, transitions, turn/round/scoring/completion, teams, bidding, player and spectator projections, reconnection snapshots, versioning, duplicate-action protection, history records, injectable deterministic RNG for tests, cryptographically secure unbiased RNG in production.
- Server-authoritative: hidden cards/tiles never reach unauthorized clients. Transitions serialized and atomically applied. Restart behavior documented. Test-only fixture game, never registered in production.

### Actual results (local)

- `bun run lint` pass; `bun run typecheck` pass; `bun run build` pass (engine-leak check passes).
- `bun test`: 114 pass / 0 fail (engine 32: rejection-sampling boundary, chi-square on `int` and `shuffle`, seeded determinism, production guard, auction rules, runtime stale/duplicate/turn/schema/apply-throws/persistence failure/50-way concurrency/completion; fixture 12: 5 variants × 25 seeded full games with card conservation, scoring/contract, illegal moves, structural hidden-info checks, 200-trial non-interference).
- `bun run test:integration`: 66 pass / 0 fail (8 new game tests: per-seat projections on private channels, outsider receives nothing, full game to completion with contiguous event versions, out-of-turn/stale/duplicate/illegal/malformed/extra-field actions, 8-way same-version race, mid-game leave aborts, restart rehydration with snapshot equality and duplicate rejection, production refuses a seeded RNG).

### Review targets

1. `GameRuntime.process` ordering and failure atomicity. Can a failed or rejected submission change state, version or the duplicate set incorrectly? Is the queue robust to thrown errors?
2. `GameService.commit`: lock order (room → session) vs lobby transactions, version predicate, P2002 → duplicate mapping, completion → `finishRoomGame`, interaction with `abortActive` and concurrent leave/sweep. Any deadlock or lost update?
3. Information isolation: `broadcast`/`messageFor`/`sync` channels and seat derivation; any path that sends raw state, `game_event` payloads or another seat's projection; sync for former members or after abort.
4. RNG: `uniformInt` correctness at boundaries, `CryptoRng` buffering, `SeededRng` exclusion in production (`assertProductionRng`, registry `createRegistry` guard, env guard).
5. Restart and rehydration: `loadFromDatabase` races (`loading` map), stale runtime eviction, `buildSeats` determinism vs setup, recent action ids.
6. Fixture rules and helper correctness (auction termination, turn order after tricks/rounds) only where they could mask engine bugs.
7. Missing tests for the above.

### Follow-up round 1 (fixes in `ok 8 files changed, 218 insertions(+), 38 deletions(-)
ok
6e48317`)

Verify these fixes for the checkpoint 3 findings (diff `c66279f..ok 8 files changed, 218 insertions(+), 38 deletions(-)
ok
6e48317`):

1. Rematch: `GameActionEnvelopeSchema` now requires `gameSessionId`. `handleAction` rejects a mismatch with STALE_VERSION. Test: "an action addressed to a previous game is rejected in the rematch".
2. Expired recipients: `realtime.emitPrivate` filters each socket on `sessionExpiresAt` and ends expired sessions instead of emitting. Test: "sockets with an expired session never receive private projections".
3. Queued actions: `SubmitRequest.guard` is re-checked inside the runtime queue (DB session lookup by the server-derived session id). Unit test: "a failing guard rejects inside the queue".
4. Snapshots come from a single source: runtime (when at least as new as the row) or the persisted row. A cached runtime older than the stored version is dropped and reloaded before submit.
5. `afterStart`/`afterAbort` never throw (they log), so `afterLeave` channel cleanup always runs.
6. `sync` selects the session with a membership predicate in the same query. Test: "a former member cannot sync the room's game".
7. Duplicate keys are `seat:actionId` in memory and on rehydration, matching the DB constraint. Unit test updated.
8. Rooms store the validated config _input_; it is parsed into the config at start.

Results: lint pass, typecheck pass, `bun test` 115/0, `bun run test:integration` 69/0, build plus leak check pass.
Report only remaining or newly introduced defects.

### Follow-up round 2 (fixes in `ok 5 files changed, 112 insertions(+), 30 deletions(-)
ok
d078730`, final round)

Verify these fixes (diff `6e48317..ok 5 files changed, 112 insertions(+), 30 deletions(-)
ok
d078730`):

1. `emitPrivate` is async and runs the batched Postgres `revalidate` on the recipient sockets right before emitting. Revoked or expired sockets are disconnected, and valid ones get their cached expiry refreshed. Test: session rows deleted in DB → victim disconnected and receives no `game:state`.
2. `SubmitRequest.context` is passed through to `CommitRequest.context`. The commit transaction, after locking the room, runs `SELECT … FROM session WHERE id = $1 FOR SHARE` and rejects with UNAUTHENTICATED if the row is missing or expired. Test: another transaction holds the room lock, the move blocks, the session is deleted, then the lock is released → UNAUTHENTICATED and the version is unchanged. A mutation check confirmed the test fails without the re-check.
3. After a successful commit, `handleAction` evicts the completed runtime first. Broadcast and room notification failures are then logged independently, and the committed version is always acknowledged.
4. Runtime test now holds the first action at persistence, queues a second, revokes it while queued, then releases. Only the first commits.

Results: lint pass, typecheck pass, `bun test` 116/0, `bun run test:integration` 70/0, build plus leak check pass.
Report only remaining or newly introduced defects of high or critical severity, plus medium ones in the changed lines.

### Checkpoint 3 outcome

Follow-up round 2 reported 4 medium findings and no critical or high ones. All four were verified and fixed without a further review round (the round limit was reached):

1. `emitPrivate` holds `FOR SHARE` on recipient session rows while emitting.
2. Post-commit notifications run after the ack (next macrotask), serialized per game via `KeyedQueue`.
3. `broadcast` isolates failures per recipient.
4. The lock regression test waits for a `pg_stat_activity` lock waiter and finishes revocation before releasing. A mutation check confirmed it fails without the commit-time re-check.

Results: lint, typecheck, build and leak check pass; `bun test` 116/0; `bun run test:integration` 70/0 on 3 consecutive runs.
