# Phase 2 track D — Türk Daması (`dama`)

Standalone specification for one implementation session. Follow it exactly; it is enough without other planning input. If something is ambiguous, choose the simplest rule-conforming option, record it under "Variant decisions", and mention it in your report.

|               |                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Worktree      | `~/Coding_Stuff/mg-draughts`                                                                                                                  |
| Branch        | `feat/game-draughts` (based on `feat/phase2-integration`)                                                                                     |
| Package       | `games/dama` (`@magdurlar/game-dama`), catalog id(s) `dama`                                                                                   |
| Env track key | `dama` → compose project `mg-dama`                                                                                                            |
| Ports         | Postgres 55444, Redis 56384, dev HTTP 8094 (subnets edge 10.93.64.0/24, internal 10.93.65.0/24, hostdev 10.93.66.0/24)                        |
| Tests         | DB `magdurlar_dama_test` + Redis db 15 (own containers); e2e :18194 10.93.68.0/24 + 10.93.69.0/24; smoke :18294 10.93.72.0/24 + 10.93.73.0/24 |

## Files you own

| Track | Game package (src, test)   | Shared view contract       | Web                          | API int test         | e2e               | Docs                                         |
| ----- | -------------------------- | -------------------------- | ---------------------------- | -------------------- | ----------------- | -------------------------------------------- |
| D     | `games/dama/{src,test}/**` | `shared/src/games/dama.ts` | `apps/web/src/games/dama/**` | `…/dama.int.test.ts` | `e2e/dama.e2e.ts` | `docs/games/dama.md`, `docs/reviews/dama.md` |

Everything else is owned by the integration agent (see `docs/phase2/PLAN.md` §2). The placeholder `games/dama/src/index.ts`, `apps/web/src/games/dama/board.tsx` and `options.tsx` are yours to replace; keep the marker constant in `index.ts`.

## Setup (once; works in fish, zsh or bash)

```sh
cd ~/Coding_Stuff/mg-draughts
git status --short                          # must be clean
git merge --ff-only feat/phase2-integration   # picks up P0 (CP0); fails safely if the branch diverged
bun install --frozen-lockfile
bun run worktree:env dama               # fresh dev-only .env + .env.isolation; refuses to overwrite
bun run services                            # only mg-dama postgres + redis
docker compose ls                           # expect mg-dama; never touch other projects
bun test && bun run test:integration        # baseline must be green before you start
```

**Daily commands:**

- `bun test games/dama packages/shared`
- `bun run test:integration`
- `bun run dev`, then open http://localhost:8094
- `bun run test:e2e -- e2e/dama.e2e.ts`

Stop your services with `docker compose -p mg-dama -f compose.yaml -f compose.dev.yaml down`. Add `-v` only to wipe this track's own data. Never run Docker commands against another project name.

## Working rules and required tests

You implement one game track of Mağdurlar Games in your own worktree and branch. You work alone: other tracks run in parallel in other worktrees, and a separate integration agent owns every shared file.

**Read first:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/phase2/PLAN.md` §1–3 and §6–7, `packages/game-engine/src/{types,helpers,runtime,rng,testing}.ts`, `games/fixture/**` (reference implementation and tests), `apps/web/src/components/fixture-table.tsx`, `apps/web/src/games/common/*`, `apps/api/test/helpers/game-flow.ts`, `apps/api/test/game-flow.int.test.ts` and `e2e/helpers.ts`.

**Rules:**

- Edit only the files your track owns (PLAN §2). For anything else (dependencies, `bun.lock`, room or lobby pages, helpers, Docker, docs outside your two files), stop and send the integration agent a request with the reason.
- No new dependencies. TypeScript strict, no `any`, strict Zod objects for actions and config.
- Rules code is pure: no I/O, no `Date`, no `Math.random`, no `crypto`. All randomness comes from the injected `rng` in `setup`/`apply`. State is JSON-serializable, and the RNG state is never stored.
- Hidden information appears only in `projectForPlayer` for its owner. `EngineEvent` payloads stay server-side.
- `apps/web` never imports your game package; it imports only `@magdurlar/shared/games/dama`. Biome, the Vite server-only guard and the bundle leak check all enforce this.
- Rule rejection messages (`reject(code, message)`) are shown to players: Turkish, user-safe, and they never reveal hidden information. UI text is Turkish; code and comments are English.
- Work red-green-refactor and make small Conventional Commits. Never claim a test passed without running it.
- Do not push to `main`, merge into other branches, rebase or force-push. Do not touch production, Cloudflare or DNS. Run Docker only through the commands in PLAN §7, which use your own compose project.

**Contract:**

- `games/dama/src/index.ts` keeps the existing marker constant, exports the definition(s) built with `defineGame`, and sets `export const registration: readonly AnyGameDefinition[] = [def as unknown as AnyGameDefinition, …]`. That line is what makes the game available; `apps/api/test/production-games.test.ts` checks it against the catalog.
- `id`, `minPlayers` and `maxPlayers` equal the `GAME_CATALOG` entry, and `meta` is not set.
- The `configSchema` is strict, every key has a `.default(…)`, and the schema itself has `.default({…})`, so `{}` is valid.
- View, action and config input types live in `packages/shared/src/games/dama.ts`. `projectForPlayer`/`projectForSpectator` return exactly those types.
- The board is the default export of `apps/web/src/games/dama/board.tsx`, typed `(props: BoardProps) => JSX.Element`. It narrows `props.message.view` with a type guard, renders only the projection, and calls `props.onAction(body)` with the action body only (never a seat, user or session id). If the game has config, `options.tsx` (default export, `OptionsProps`) emits only keys the strict schema accepts. Both files already exist as placeholders and the registries are already wired.
- Boards: buttons with Turkish `aria-label`s (keyboard playable, no drag-only interactions), the `TurnIndicator` from `games/common` (keeps `data-testid="turn-indicator"`), `data-testid`/`data-card`/`data-tile` hooks for e2e, Tailwind classes with the existing felt/cream/brass tokens, no inline `style` (strict CSP), and `motion-safe:` for animations.

**Variant decisions:** every rule choice where Turkish practice varies (each "_Decision_" in your spec, plus any you have to make) goes in a **"Varyant kararları / Variant decisions"** section of `docs/games/dama.md`, with the reason, and is listed in your review brief. Do not leave a variant implicit in code.

**Required tests:**

- **Unit tests** (`games/dama/test`, run by `bun test`):
  - (a) Setup and config parsing, including invalid configs.
  - (b) Every rule in your acceptance list, positive and negative, mostly on hand-constructed states. States are plain JSON, so build them directly.
  - (c) **Bounded, reproducible playouts.** Use a fixed seed list (e.g. `for (let seed = 1; seed <= N; seed++)` with `SeededRng(seed)`) and pick moves with the same seeded RNG from a legal-action generator, so any failure reproduces from its seed. Every playout has a hard step cap, and every step checks invariants and `assertJsonRoundTrip`.
    - If your spec says termination is **guaranteed**, exceeding the cap fails the test, and a comment states why the game terminates.
    - Otherwise, uniform random playouts assert invariants only up to the cap. **Completion** is then proven with a **directed legal strategy** (e.g. finish when possible, prefer progress) on a fixed seed list, plus **explicit completion scenarios** built from hand-constructed states.
    - Never assume uniform random play terminates.
    - Size: ≥ 200 seeds for card and tile games, ≥ 50 for board games. Keep the whole file under ~10 s.
  - (d) `outcome` correctness (winners, scores, `teamScores` for team modes).
  - (e) Projections:
    - Hidden fields never appear for other seats or spectators (use `findKeyPaths` on the forbidden field names).
    - The **non-interference test**: permuting other players' hidden items and the undealt stock in the state leaves every other seat's and the spectator's projection byte-identical.
    - For perfect-information games, the player and spectator views are equal except for seat-specific hints.
- **API integration tests** (`apps/api/test/games/dama.int.test.ts`, using `startTestServer({}, { rng: new SeededRng(n), socketRateLimit: { capacity: 500, refillPerSecond: 500 } })` and `startGame`/`assertPrivateDelivery` from `helpers/game-flow.ts`):
  - Each socket receives only its own projection. `assertPrivateDelivery` checks the addressed seat, the seat→user mapping, the session and strictly increasing versions.
  - For hidden-information games, also assert per version that a seat's private items never appear in another seat's push of the **same version**.
  - A scripted legal sequence is accepted and versions increase.
  - Out-of-turn, illegal, malformed, wrong-session and stale actions are rejected, and the version is unchanged.
  - The game reaches completion with an `outcome`, and the room returns to `WAITING`. If no short natural completion exists, use a config that shortens the game (§6) or a deterministic directed strategy. Do not write state into the database.
  - After a server restart mid-game (see "restart and reconnection" in `apps/api/test/game.int.test.ts`), `game:sync` returns the same projection and play continues.
- **e2e tests** (`e2e/dama.e2e.ts`, using `e2e/helpers.ts`):
  - Start the game through the UI with `createRoomAndStart` in two or four browser contexts.
  - Perform at least one legal action through the UI and see it reflected for the other player(s).
  - Call `ownGameMessages(player)` for every browser. It checks that every captured `game:state` push and `game:sync` reply was addressed to that browser's own seat and user id, with increasing versions.
  - For hidden-information games, pick specific versions from the returned messages and compare the private items of **that version** with what the page showed at that point (read the DOM right after observing that version). Assert that no other seat's private items or private field names appear in any captured payload. Do not compare only the final DOM state.

**Verify before reporting** (all with your isolation settings, PLAN §7): `bun run lint`, `bun run typecheck`, `bun test`, `bun run test:integration`, `bun run build` (includes the leak check), and `bun run test:e2e -- e2e/dama.e2e.ts`. Report the actual pass/fail counts.

**Review (exactly one Codex review, plus at most one follow-up):**

- Write `docs/reviews/dama.md`: scope (`git diff feat/phase2-integration...HEAD`), rules implemented, variant decisions, and focus areas (rule correctness, hidden information, validation completeness, purity, bundle separation, test gaps).
- Run the Codex command from PLAN §7. Verify each finding before fixing it, fix the confirmed ones, and re-run the affected tests. Run at most one follow-up review. Record each finding and its disposition in the review file.
- Then report to the integration agent: branch, head SHA, test counts, review findings with dispositions, any requests for shared-file changes, and open questions. Send no conversation transcript.

## Game specification: Türk Daması: `games/dama`, id `dama` (2 seats)

**Rules (canonical Turkish draughts):**

- **Setup.** 8×8 board using all 64 squares. 16 men per side on ranks 2–3 (white) and 6–7 (black). White moves first; the `rng` assigns colours to seats.
- **Men** (taş) move one square forward or sideways, never backwards or diagonally. They capture by jumping forward or sideways over an adjacent enemy piece onto the empty square behind it.
- **Kings** (dama) move any distance orthogonally, like a rook. They capture by jumping over exactly one enemy piece at any distance, with only empty squares between, and may land on any empty square beyond it.
- **Capturing.**
  - Capturing is **mandatory**, and the player must take the **maximum number of pieces**; men and kings count the same. Among maximal sequences the player chooses freely.
  - Multi-captures continue.
  - Captured pieces are **removed immediately** as they are jumped (Turkish rule), so a square can be crossed again, but no piece can be captured twice.
  - Within a multi-capture a king may not reverse direction 180°.
- **Promotion.** A man reaching the last rank becomes a king. _Decision:_ if it arrives during a capture sequence it continues as a man (sideways captures only) and is promoted when the move ends.
- **End.** A player with no pieces or no legal move loses. Resign. Draw by agreement (offer and respond, as in chess). _Decision:_ an automatic draw if each side has exactly one piece and that piece is a king, or after 50 consecutive moves per side (100 plies) with no capture and no man move.

**Implementation:**

- **Actions:** `{type:"move", path: Square[]}`, where `path` is the start square followed by every landing square, so a king's landing choices are explicit; plus `{type:"resign"}`, `{type:"offerDraw"}` and `{type:"respondDraw", accept}`.
- `validate` requires `path` to match a legal move exactly. Generate every legal move with the maximum-capture filter.
- `activeSeats` returns both seats while the game is live.
- **View** (public, plus seat): `white: seat`, `board` (64 entries of {color, king}|null), `turn`, `legalMoves: {path: Square[], captures: number}[]`, `lastMove: {path, captured: Square[]}|null`, `drawOffer`, `quietPlies`, `result: {winner|null, reason}|null`.

**Board:** an 8×8 grid of buttons. Select a piece, then step through the landing squares (the UI filters `legalMoves` by the selected prefix), and highlight captured squares. Orientation follows the player's colour.

**Acceptance:**

- Men never move backwards or diagonally.
- Taking the maximum capture is enforced even when a smaller capture is available.
- A king captures at range, and its landing choice is honoured.
- Immediate removal is tested on a crafted position where the outcome depends on it.
- A 180° reversal is rejected.
- Promotion happens at the end of the move, including the mid-capture case.
- No pieces or no moves means a loss.
- The draw rules and resign work.
- Random playouts terminate, because the quiet-move counter guarantees it.

**Termination:** guaranteed by the quiet-move counter (100 plies without a capture or man move = draw), the finite number of man moves and captures, and the one-king-each draw. Random playouts must finish under the cap.

**Variant decisions to document** (Turkish draughts rules differ between sources):

- the maximum-capture rule counts men and kings equally, with free choice among maximal sequences;
- immediate removal of captured pieces;
- no 180° king reversal within a capture;
- a man promoted mid-capture continues as a man and is crowned at the end of the move;
- kings fly orthogonally and may land on any empty square beyond the captured piece;
- the automatic draws (one king each, 100 quiet plies);
- no pieces or no legal move means a loss;
- random colour assignment, with white moving first.

Each item needs a dedicated test.

## Reference: shared interfaces and integration requirements (PLAN §6)

- **Engine:** `GameDefinition<Config, State, Action, PlayerView, SpectatorView>` and `defineGame`, unchanged. `GameStateMessage<View>` from `@magdurlar/shared` carries `view`.
- **Package API:** `export const registration: readonly AnyGameDefinition[]` (picked up by `apps/api/src/games/production-games.ts`), plus typed named exports of each definition and of the state, config and action types for tests.
- **View contracts:** `@magdurlar/shared/games/<pkg>` (file `packages/shared/src/games/<pkg>.ts`) holds types plus pure browser-safe helpers (card codes, labels, square names). Nothing secret and no engine imports; Biome blocks them for `packages/shared`.
- **Web board** (`apps/web/src/games/common/types.ts`):

  ```ts
  interface BoardProps {
    message: GameStateMessage;            // message.view is unknown: narrow it with your type guard
    nameOf(seat: number): string;
    onAction(action: Record<string, unknown>): void; // action body only
    pending: boolean;                     // disable controls while true
  }
  interface OptionsProps {
    gameId: string;
    capacity: number;
    value: Record<string, unknown>;
    onChange(value: Record<string, unknown>): void;
    disabled: boolean;
  }
  ```

  `boards.ts`/`options.ts` map catalog ids to the lazy default exports. A shared module branches on `message.gameId` (okey/okey-101, ihaleli-batak/esli-batak). The room page wraps boards in Suspense and an error boundary; the lobby sends the options value as `gameConfig` and resets it when the game changes.
- **Identity:** boards send `onAction(actionBody)` only. `room.tsx` adds `gameSessionId`, `actionId` and `expectedVersion`. A board never sends a seat or user id.
- **Error text:** the client shows the server's Turkish message for `ILLEGAL_ACTION`/`INVALID_STATE` (it already did, verified in P0), so `reject()` messages must be player-facing Turkish.
- **Short configurations** for completion tests: Pişti `targetScore: 51`, Tavla `matchPoints: 1`, Okey `startingPoints: 10`, 101 `hands: 1`, Batak `hands: 4`. Chess and Dama need no config.
- **Persistence and randomness:** nothing extra. The runtime persists each transition before broadcast and injects `CryptoRng` in production. Games draw only from `ctx.rng` in `setup` and `apply` and keep no RNG state.
- **Test helpers:**
  - `apps/api/test/helpers/game-flow.ts`: `startGame`, `GameTable.act/actOk/sync/waitForVersion`, `assertPrivateDelivery`, `until`.
  - `e2e/helpers.ts`: `register` (with `userId`), `createRoomAndStart`, `gameMessages`, `ownGameMessages`, `trafficOf`, `seat`.

## Review and report

Codex review (once, plus at most one follow-up after fixes):

```sh
codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review branch feat/game-draughts (git diff feat/phase2-integration...HEAD) according to docs/reviews/dama.md. Report verified findings with file:line, severity, and a failing scenario."
```

Final report to the integration agent (no transcript):

```text
Track D Türk Daması — branch feat/game-draughts @ <sha>
Tests: lint ok | typecheck ok | bun test <n pass/0 fail> | integration <n/0> | build+leak ok | e2e <n/0>
Codex: <n findings> → <fixed / rejected with reason>; follow-up: <none / result>
Variant decisions: docs/games/dama.md#variant-decisions (<count>)
Shared-file requests: <none / list>
Open questions: <none / list>
```
