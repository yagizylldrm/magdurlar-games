# Phase 2 track C — Tavla (`tavla`)

Standalone specification for one implementation session. Follow it exactly; it is enough without other planning input. If something is ambiguous, choose the simplest rule-conforming option, record it under "Variant decisions", and mention it in your report.

|               |                                                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Worktree      | `~/Coding_Stuff/mg-backgammon`                                                                                                                 |
| Branch        | `feat/game-backgammon` (based on `feat/phase2-integration`)                                                                                    |
| Package       | `games/tavla` (`@magdurlar/game-tavla`), catalog id(s) `tavla`                                                                                 |
| Env track key | `tavla` → compose project `mg-tavla`                                                                                                           |
| Ports         | Postgres 55443, Redis 56383, dev HTTP 8093 (subnets edge 10.93.48.0/24, internal 10.93.49.0/24, hostdev 10.93.50.0/24)                         |
| Tests         | DB `magdurlar_tavla_test` + Redis db 15 (own containers); e2e :18193 10.93.52.0/24 + 10.93.53.0/24; smoke :18293 10.93.56.0/24 + 10.93.57.0/24 |

## Files you own

| Track | Game package (src, test)    | Shared view contract        | Web                           | API int test          | e2e                | Docs                                           |
| ----- | --------------------------- | --------------------------- | ----------------------------- | --------------------- | ------------------ | ---------------------------------------------- |
| C     | `games/tavla/{src,test}/**` | `shared/src/games/tavla.ts` | `apps/web/src/games/tavla/**` | `…/tavla.int.test.ts` | `e2e/tavla.e2e.ts` | `docs/games/tavla.md`, `docs/reviews/tavla.md` |

Everything else is owned by the integration agent (see `docs/phase2/PLAN.md` §2). The placeholder `games/tavla/src/index.ts`, `apps/web/src/games/tavla/board.tsx` and `options.tsx` are yours to replace; keep the marker constant in `index.ts`.

## Setup (once; works in fish, zsh or bash)

```sh
cd ~/Coding_Stuff/mg-backgammon
git status --short                          # must be clean
git merge --ff-only feat/phase2-integration   # picks up P0 (CP0); fails safely if the branch diverged
bun install --frozen-lockfile
bun run worktree:env tavla               # fresh dev-only .env + .env.isolation; refuses to overwrite
bun run services                            # only mg-tavla postgres + redis
docker compose ls                           # expect mg-tavla; never touch other projects
bun test && bun run test:integration        # baseline must be green before you start
```

**Daily commands:**

- `bun test games/tavla packages/shared`
- `bun run test:integration`
- `bun run dev`, then open http://localhost:8093
- `bun run test:e2e -- e2e/tavla.e2e.ts`

Stop your services with `docker compose -p mg-tavla -f compose.yaml -f compose.dev.yaml down`. Add `-v` only to wipe this track's own data. Never run Docker commands against another project name.

## Working rules and required tests

You implement one game track of Mağdurlar Games in your own worktree and branch. You work alone: other tracks run in parallel in other worktrees, and a separate integration agent owns every shared file.

**Read first:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/phase2/PLAN.md` §1–3 and §6–7, `packages/game-engine/src/{types,helpers,runtime,rng,testing}.ts`, `games/fixture/**` (reference implementation and tests), `apps/web/src/components/fixture-table.tsx`, `apps/web/src/games/common/*`, `apps/api/test/helpers/game-flow.ts`, `apps/api/test/game-flow.int.test.ts` and `e2e/helpers.ts`.

**Rules:**

- Edit only the files your track owns (PLAN §2). For anything else (dependencies, `bun.lock`, room or lobby pages, helpers, Docker, docs outside your two files), stop and send the integration agent a request with the reason.
- No new dependencies. TypeScript strict, no `any`, strict Zod objects for actions and config.
- Rules code is pure: no I/O, no `Date`, no `Math.random`, no `crypto`. All randomness comes from the injected `rng` in `setup`/`apply`. State is JSON-serializable, and the RNG state is never stored.
- Hidden information appears only in `projectForPlayer` for its owner. `EngineEvent` payloads stay server-side.
- `apps/web` never imports your game package; it imports only `@magdurlar/shared/games/tavla`. Biome, the Vite server-only guard and the bundle leak check all enforce this.
- Rule rejection messages (`reject(code, message)`) are shown to players: Turkish, user-safe, and they never reveal hidden information. UI text is Turkish; code and comments are English.
- Work red-green-refactor and make small Conventional Commits. Never claim a test passed without running it.
- Do not push to `main`, merge into other branches, rebase or force-push. Do not touch production, Cloudflare or DNS. Run Docker only through the commands in PLAN §7, which use your own compose project.

**Contract:**

- `games/tavla/src/index.ts` keeps the existing marker constant, exports the definition(s) built with `defineGame`, and sets `export const registration: readonly AnyGameDefinition[] = [def as unknown as AnyGameDefinition, …]`. That line is what makes the game available; `apps/api/test/production-games.test.ts` checks it against the catalog.
- `id`, `minPlayers` and `maxPlayers` equal the `GAME_CATALOG` entry, and `meta` is not set.
- The `configSchema` is strict, every key has a `.default(…)`, and the schema itself has `.default({…})`, so `{}` is valid.
- View, action and config input types live in `packages/shared/src/games/tavla.ts`. `projectForPlayer`/`projectForSpectator` return exactly those types.
- The board is the default export of `apps/web/src/games/tavla/board.tsx`, typed `(props: BoardProps) => JSX.Element`. It narrows `props.message.view` with a type guard, renders only the projection, and calls `props.onAction(body)` with the action body only (never a seat, user or session id). If the game has config, `options.tsx` (default export, `OptionsProps`) emits only keys the strict schema accepts. Both files already exist as placeholders and the registries are already wired.
- Boards: buttons with Turkish `aria-label`s (keyboard playable, no drag-only interactions), the `TurnIndicator` from `games/common` (keeps `data-testid="turn-indicator"`), `data-testid`/`data-card`/`data-tile` hooks for e2e, Tailwind classes with the existing felt/cream/brass tokens, no inline `style` (strict CSP), and `motion-safe:` for animations.

**Variant decisions:** every rule choice where Turkish practice varies (each "_Decision_" in your spec, plus any you have to make) goes in a **"Varyant kararları / Variant decisions"** section of `docs/games/tavla.md`, with the reason, and is listed in your review brief. Do not leave a variant implicit in code.

**Required tests:**

- **Unit tests** (`games/tavla/test`, run by `bun test`):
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
- **API integration tests** (`apps/api/test/games/tavla.int.test.ts`, using `startTestServer({}, { rng: new SeededRng(n), socketRateLimit: { capacity: 500, refillPerSecond: 500 } })` and `startGame`/`assertPrivateDelivery` from `helpers/game-flow.ts`):
  - Each socket receives only its own projection. `assertPrivateDelivery` checks the addressed seat, the seat→user mapping, the session and strictly increasing versions.
  - For hidden-information games, also assert per version that a seat's private items never appear in another seat's push of the **same version**.
  - A scripted legal sequence is accepted and versions increase.
  - Out-of-turn, illegal, malformed, wrong-session and stale actions are rejected, and the version is unchanged.
  - The game reaches completion with an `outcome`, and the room returns to `WAITING`. If no short natural completion exists, use a config that shortens the game (§6) or a deterministic directed strategy. Do not write state into the database.
  - After a server restart mid-game (see "restart and reconnection" in `apps/api/test/game.int.test.ts`), `game:sync` returns the same projection and play continues.
- **e2e tests** (`e2e/tavla.e2e.ts`, using `e2e/helpers.ts`):
  - Start the game through the UI with `createRoomAndStart` in two or four browser contexts.
  - Perform at least one legal action through the UI and see it reflected for the other player(s).
  - Call `ownGameMessages(player)` for every browser. It checks that every captured `game:state` push and `game:sync` reply was addressed to that browser's own seat and user id, with increasing versions.
  - For hidden-information games, pick specific versions from the returned messages and compare the private items of **that version** with what the page showed at that point (read the DOM right after observing that version). Assert that no other seat's private items or private field names appear in any captured payload. Do not compare only the final DOM state.

**Verify before reporting** (all with your isolation settings, PLAN §7): `bun run lint`, `bun run typecheck`, `bun test`, `bun run test:integration`, `bun run build` (includes the leak check), and `bun run test:e2e -- e2e/tavla.e2e.ts`. Report the actual pass/fail counts.

**Review (exactly one Codex review, plus at most one follow-up):**

- Write `docs/reviews/tavla.md`: scope (`git diff feat/phase2-integration...HEAD`), rules implemented, variant decisions, and focus areas (rule correctness, hidden information, validation completeness, purity, bundle separation, test gaps).
- Run the Codex command from PLAN §7. Verify each finding before fixing it, fix the confirmed ones, and re-run the affected tests. Run at most one follow-up review. Record each finding and its disposition in the review file.
- Then report to the integration agent: branch, head SHA, test counts, review findings with dispositions, any requests for shared-file changes, and open questions. Send no conversation transcript.

## Game specification: Tavla: `games/tavla`, id `tavla` (2 seats)

**Rules:** Turkish _Tavla_ (classic backgammon movement; Mars scoring; **no doubling cube**).

- **Setup.** 15 checkers each in the standard position. Points are numbered 1–24 from seat 0's perspective:
  - Seat 0 (white) moves 24 → 1 with home 1–6. Seat 1 (black) moves 1 → 24 with home 19–24.
  - White starts with 2 on 24, 5 on 13, 3 on 8 and 5 on 6; black mirrors it (2 on 1, 5 on 12, 3 on 17, 5 on 19).
- **Opening.** Each player rolls one die, and ties re-roll. _Decision (Turkish custom):_ the higher roller starts and then rolls both dice for their first turn. The opening roll is an explicit `roll` action by each player; the server rolls with `rng.int(6)`.
- **Turn.** `roll` and then `move` steps. Doubles give four moves.
  - A player must use as many dice as possible; if only one die can be played, the larger one must be used if possible.
  - Checkers on the bar must re-enter first.
  - A point held by 2 or more opposing checkers is blocked. A single opposing checker (a blot) is hit and sent to the bar.
  - Bearing off is allowed once all 15 checkers are in the home board: exact die, or a higher die from the highest occupied point.
  - When no legal move remains, the turn passes automatically (an event and `lastRoll` show it). _Decision:_ no undo within a turn.
- **Game scoring.** Oyun = 1 point. Mars (the loser bore off no checkers) = 2 points. _Decision:_ no triple (backgammon / katmerli) and no cube.
- **Match.** Config `matchPoints: 1|3|5|7`, default 5. A new game re-runs the opening roll. Resign concedes the **match**.

**Implementation:**

- `validate` checks a step against the set of maximal legal move sequences: the step must be the prefix of a sequence that uses the maximum number of dice, under the higher-die rule. Generate these by DFS from the remaining dice.
- **Actions:** `{type:"roll"}`, `{type:"move", from: 1..24|"bar", to: 1..24|"off", die: 1..6}`, `{type:"resign"}`.
- **View** (public, plus seat):
  - `colors: [seat0: "white", seat1: "black"]`, `points: {owner: seat|null, count}[24]`, `bar: [n, n]`, `off: [n, n]`;
  - `phase: "opening"|"roll"|"move"|"gameOver"|"matchOver"`, `turn`, `dice: number[]` (remaining), `lastRoll`, `openingRolls: [n|null, n|null]`;
  - `legalSteps: {from,to,die}[]` (for the player to act), `matchPoints`, `score: [n, n]`, `gameNumber`, `lastGame: {winner, points, mars}|null`.

**Board:** a classic two-half board with point triangles drawn in CSS or SVG, checker stacks with counts, the bar and the borne-off trays, a dice display, click-a-checker then click-a-highlighted-destination, and a Roll button. The board is oriented to the player's colour.

**Acceptance:**

- The opening roll decides the starter, and ties re-roll.
- Moving onto a blocked point is rejected.
- A hit sends the checker to the bar, and entering from the bar takes priority.
- Maximum dice usage and the higher-die rule are tested on crafted positions.
- Doubles give four moves.
- Bearing off with an exact or higher die, and bearing off is refused while any checker is outside home.
- Auto-pass when blocked.
- Mars scores 2, and the match ends at `matchPoints`.
- Conservation: 15 checkers per side at every step.
- Dice come only from `rng`.

**Termination:** terminates with probability 1 but is **not** bounded under uniform random play (hits can repeat). Uniform playouts assert invariants up to a cap. Completion uses a **directed strategy**: prefer bearing off, then moves that do not leave blots, then random. Run it on a fixed seed list, plus explicit scenarios (a bear-off race, mars, a 1-point match).

**Variant decisions to document:** single-die opening roll, after which the winner rolls both dice (Turkish custom); no doubling cube; mars = 2 points and no katmerli/backgammon triple; maximum-dice and higher-die rules; automatic pass; no undo; resignation concedes the match.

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
codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review branch feat/game-backgammon (git diff feat/phase2-integration...HEAD) according to docs/reviews/tavla.md. Report verified findings with file:line, severity, and a failing scenario."
```

Final report to the integration agent (no transcript):

```text
Track C Tavla — branch feat/game-backgammon @ <sha>
Tests: lint ok | typecheck ok | bun test <n pass/0 fail> | integration <n/0> | build+leak ok | e2e <n/0>
Codex: <n findings> → <fixed / rejected with reason>; follow-up: <none / result>
Variant decisions: docs/games/tavla.md#variant-decisions (<count>)
Shared-file requests: <none / list>
Open questions: <none / list>
```
