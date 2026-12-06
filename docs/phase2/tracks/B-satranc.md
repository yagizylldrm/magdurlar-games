# Phase 2 track B — Satranç (`satranc`)

Standalone specification for one implementation session. Follow it exactly; it is enough without other planning input. If something is ambiguous, choose the simplest rule-conforming option, record it under "Variant decisions", and mention it in your report.

|               |                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Worktree      | `~/Coding_Stuff/mg-chess`                                                                                                                        |
| Branch        | `feat/game-chess` (based on `feat/phase2-integration`)                                                                                           |
| Package       | `games/satranc` (`@magdurlar/game-satranc`), catalog id(s) `satranc`                                                                             |
| Env track key | `satranc` → compose project `mg-satranc`                                                                                                         |
| Ports         | Postgres 55442, Redis 56382, dev HTTP 8092 (subnets edge 10.93.32.0/24, internal 10.93.33.0/24, hostdev 10.93.34.0/24)                           |
| Tests         | DB `magdurlar_satranc_test` + Redis db 15 (own containers); e2e :18192 10.93.36.0/24 + 10.93.37.0/24; smoke :18292 10.93.40.0/24 + 10.93.41.0/24 |

## Files you own

| Track | Game package (src, test)      | Shared view contract          | Web                             | API int test            | e2e                  | Docs                                               |
| ----- | ----------------------------- | ----------------------------- | ------------------------------- | ----------------------- | -------------------- | -------------------------------------------------- |
| B     | `games/satranc/{src,test}/**` | `shared/src/games/satranc.ts` | `apps/web/src/games/satranc/**` | `…/satranc.int.test.ts` | `e2e/satranc.e2e.ts` | `docs/games/satranc.md`, `docs/reviews/satranc.md` |

Everything else is owned by the integration agent (see `docs/phase2/PLAN.md` §2). The placeholder `games/satranc/src/index.ts`, `apps/web/src/games/satranc/board.tsx` and `options.tsx` are yours to replace; keep the marker constant in `index.ts`.

## Setup (once; works in fish, zsh or bash)

```sh
cd ~/Coding_Stuff/mg-chess
git status --short                          # must be clean
git merge --ff-only feat/phase2-integration   # picks up P0 (CP0); fails safely if the branch diverged
bun install --frozen-lockfile
bun run worktree:env satranc               # fresh dev-only .env + .env.isolation; refuses to overwrite
bun run services                            # only mg-satranc postgres + redis
docker compose ls                           # expect mg-satranc; never touch other projects
bun test && bun run test:integration        # baseline must be green before you start
```

**Daily commands:**

- `bun test games/satranc packages/shared`
- `bun run test:integration`
- `bun run dev`, then open http://localhost:8092
- `bun run test:e2e -- e2e/satranc.e2e.ts`

Stop your services with `docker compose -p mg-satranc -f compose.yaml -f compose.dev.yaml down`. Add `-v` only to wipe this track's own data. Never run Docker commands against another project name.

## Working rules and required tests

You implement one game track of Mağdurlar Games in your own worktree and branch. You work alone: other tracks run in parallel in other worktrees, and a separate integration agent owns every shared file.

**Read first:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/phase2/PLAN.md` §1–3 and §6–7, `packages/game-engine/src/{types,helpers,runtime,rng,testing}.ts`, `games/fixture/**` (reference implementation and tests), `apps/web/src/components/fixture-table.tsx`, `apps/web/src/games/common/*`, `apps/api/test/helpers/game-flow.ts`, `apps/api/test/game-flow.int.test.ts` and `e2e/helpers.ts`.

**Rules:**

- Edit only the files your track owns (PLAN §2). For anything else (dependencies, `bun.lock`, room or lobby pages, helpers, Docker, docs outside your two files), stop and send the integration agent a request with the reason.
- No new dependencies. TypeScript strict, no `any`, strict Zod objects for actions and config.
- Rules code is pure: no I/O, no `Date`, no `Math.random`, no `crypto`. All randomness comes from the injected `rng` in `setup`/`apply`. State is JSON-serializable, and the RNG state is never stored.
- Hidden information appears only in `projectForPlayer` for its owner. `EngineEvent` payloads stay server-side.
- `apps/web` never imports your game package; it imports only `@magdurlar/shared/games/satranc`. Biome, the Vite server-only guard and the bundle leak check all enforce this.
- Rule rejection messages (`reject(code, message)`) are shown to players: Turkish, user-safe, and they never reveal hidden information. UI text is Turkish; code and comments are English.
- Work red-green-refactor and make small Conventional Commits. Never claim a test passed without running it.
- Do not push to `main`, merge into other branches, rebase or force-push. Do not touch production, Cloudflare or DNS. Run Docker only through the commands in PLAN §7, which use your own compose project.

**Contract:**

- `games/satranc/src/index.ts` keeps the existing marker constant, exports the definition(s) built with `defineGame`, and sets `export const registration: readonly AnyGameDefinition[] = [def as unknown as AnyGameDefinition, …]`. That line is what makes the game available; `apps/api/test/production-games.test.ts` checks it against the catalog.
- `id`, `minPlayers` and `maxPlayers` equal the `GAME_CATALOG` entry, and `meta` is not set.
- The `configSchema` is strict, every key has a `.default(…)`, and the schema itself has `.default({…})`, so `{}` is valid.
- View, action and config input types live in `packages/shared/src/games/satranc.ts`. `projectForPlayer`/`projectForSpectator` return exactly those types.
- The board is the default export of `apps/web/src/games/satranc/board.tsx`, typed `(props: BoardProps) => JSX.Element`. It narrows `props.message.view` with a type guard, renders only the projection, and calls `props.onAction(body)` with the action body only (never a seat, user or session id). If the game has config, `options.tsx` (default export, `OptionsProps`) emits only keys the strict schema accepts. Both files already exist as placeholders and the registries are already wired.
- Boards: buttons with Turkish `aria-label`s (keyboard playable, no drag-only interactions), the `TurnIndicator` from `games/common` (keeps `data-testid="turn-indicator"`), `data-testid`/`data-card`/`data-tile` hooks for e2e, Tailwind classes with the existing felt/cream/brass tokens, no inline `style` (strict CSP), and `motion-safe:` for animations.

**Variant decisions:** every rule choice where Turkish practice varies (each "_Decision_" in your spec, plus any you have to make) goes in a **"Varyant kararları / Variant decisions"** section of `docs/games/satranc.md`, with the reason, and is listed in your review brief. Do not leave a variant implicit in code.

**Required tests:**

- **Unit tests** (`games/satranc/test`, run by `bun test`):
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
- **API integration tests** (`apps/api/test/games/satranc.int.test.ts`, using `startTestServer({}, { rng: new SeededRng(n), socketRateLimit: { capacity: 500, refillPerSecond: 500 } })` and `startGame`/`assertPrivateDelivery` from `helpers/game-flow.ts`):
  - Each socket receives only its own projection. `assertPrivateDelivery` checks the addressed seat, the seat→user mapping, the session and strictly increasing versions.
  - For hidden-information games, also assert per version that a seat's private items never appear in another seat's push of the **same version**.
  - A scripted legal sequence is accepted and versions increase.
  - Out-of-turn, illegal, malformed, wrong-session and stale actions are rejected, and the version is unchanged.
  - The game reaches completion with an `outcome`, and the room returns to `WAITING`. If no short natural completion exists, use a config that shortens the game (§6) or a deterministic directed strategy. Do not write state into the database.
  - After a server restart mid-game (see "restart and reconnection" in `apps/api/test/game.int.test.ts`), `game:sync` returns the same projection and play continues.
- **e2e tests** (`e2e/satranc.e2e.ts`, using `e2e/helpers.ts`):
  - Start the game through the UI with `createRoomAndStart` in two or four browser contexts.
  - Perform at least one legal action through the UI and see it reflected for the other player(s).
  - Call `ownGameMessages(player)` for every browser. It checks that every captured `game:state` push and `game:sync` reply was addressed to that browser's own seat and user id, with increasing versions.
  - For hidden-information games, pick specific versions from the returned messages and compare the private items of **that version** with what the page showed at that point (read the DOM right after observing that version). Assert that no other seat's private items or private field names appear in any captured payload. Do not compare only the final DOM state.

**Verify before reporting** (all with your isolation settings, PLAN §7): `bun run lint`, `bun run typecheck`, `bun test`, `bun run test:integration`, `bun run build` (includes the leak check), and `bun run test:e2e -- e2e/satranc.e2e.ts`. Report the actual pass/fail counts.

**Review (exactly one Codex review, plus at most one follow-up):**

- Write `docs/reviews/satranc.md`: scope (`git diff feat/phase2-integration...HEAD`), rules implemented, variant decisions, and focus areas (rule correctness, hidden information, validation completeness, purity, bundle separation, test gaps).
- Run the Codex command from PLAN §7. Verify each finding before fixing it, fix the confirmed ones, and re-run the affected tests. Run at most one follow-up review. Record each finding and its disposition in the review file.
- Then report to the integration agent: branch, head SHA, test counts, review findings with dispositions, any requests for shared-file changes, and open questions. Send no conversation transcript.

## Game specification: Satranç: `games/satranc`, id `satranc` (2 seats)

**Rules:** the FIDE Laws of Chess for movement, check, checkmate and stalemate, implemented with an in-house move generator (no libraries). The draw rules below are **platform-specific variants**, not FIDE claim procedures: document them that way in `docs/games/satranc.md` and do not claim exact FIDE compliance.

- Every move type: castling (with the full conditions), en passant, and promotion to q/r/b/n.
- Check, checkmate and stalemate.
- **Automatic draws (platform variant).** No claims: the server ends the game immediately on any of these.
  - **Threefold repetition.** The same position occurs for the third time. A position key is piece placement + side to move + castling rights + an en passant file **only if an en passant capture is legally available**: a pawn of the side to move can capture en passant without leaving its own king in check. A double pawn push that allows no legal en passant capture yields the same key as the position without the en passant square, as in FIDE Article 9.2.
  - **Fifty moves.** 100 half-moves without a capture or pawn move. FIDE's 75-move rule is not used separately.
  - **Insufficient material.** K vs K, K+B vs K, K+N vs K, and K+B vs K+B with all bishops on the same colour. Other dead positions are not detected.
- Draw by agreement and resignation (resign concedes the game).
- **Colours:** the `rng` chooses which seat plays White at setup. _Decision:_ no clocks this phase.
- **Config:** `{}`, with no options.

**Implementation:**

- Board as an array of 64 squares, castling rights, en passant square, half-move clock, full-move number, and repetition position keys stored as strings in state.
- FEN import and export (used by the tests).
- SAN for the move history.
- `activeSeats` returns both seats while the game is live (resign and draw are allowed off-turn); `validate` enforces turn order for `move`.
- **Actions:**
  - `{type:"move", from: Square, to: Square, promotion?: "q"|"r"|"b"|"n"}` (promotion required exactly when a pawn reaches the last rank);
  - `{type:"resign"}`, `{type:"offerDraw"}`, `{type:"respondDraw", accept: boolean}`.
  - A pending draw offer is cleared by the offerer's opponent moving or answering. One pending offer at a time; the offerer cannot accept their own offer.
- **View** (identical for players and spectators, plus a seat): `white: seat`, `fen`, `board` (64 entries of piece|null), `turn: "w"|"b"`, `legalMoves: {from,to,promotion?}[]` (for the side to move, public), `check`, `history: {san, from, to}[]`, `lastMove`, `drawOffer: seat|null`, `result: {winner: seat|null, reason: "checkmate"|"resign"|"stalemate"|"repetition"|"fifty"|"material"|"agreement"}|null`.
- **Outcome:** winner `[seat]`, or `[]` for a draw; scores 1/0 or ½/½, stored as 1/0 or 0.5/0.5.

**Board:** an 8×8 grid of buttons with board-orientation flip for Black, SVG pieces of your own making (in-component), last-move and check highlights, a promotion picker dialog, a move list, and Resign / Draw buttons with a confirm step.

**Acceptance:**

- **Perft:** start position at depths 1–4 = 20 / 400 / 8 902 / 197 281; "Kiwipete" (`r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -`) at depths 1–3 = 48 / 2 039 / 97 862; position 3 (`8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -`) at depths 1–4 = 14 / 191 / 2 812 / 43 238.
- Castling through or out of check is rejected.
- En passant only immediately.
- Pinned pieces cannot move.
- Promotion is required and correct.
- Fool's mate ends the game with checkmate.
- Stalemate, threefold repetition, 50-move and insufficient-material positions all end in draws.
- Resign and draw-agreement flows work.
- **Repetition edge cases** (targeted tests):
  - (a) After a double push where no enemy pawn is adjacent, the key equals the key without an en passant square, so the repetition count continues.
  - (b) An adjacent enemy pawn that is **pinned** (en passant would expose its king) gives no en passant right, so the key has no en passant square.
  - (c) An adjacent pawn that can legally capture en passant makes the key differ, so the positions are not repetitions.
  - (d) Losing castling rights makes otherwise identical positions differ.
  - (e) The third occurrence ends the game and the second does not.
- **Fifty-move edge cases:** the counter resets on a capture and on a pawn move, and the 100th half-move ends the game.
- **Insufficient material:** K+B vs K+B with opposite-coloured bishops is **not** a draw.
- **Draw offers:** an offer the opponent answers by moving is cleared.

**Termination:** guaranteed, because the fifty-move rule plus the finite number of pawn moves and captures bound any game. Random playouts must finish under a cap of 6 000 plies; use ≥ 50 seeds, and keep them fast by generating legal moves once per ply.

**Variant decisions to document:** automatic (not claimed) threefold, fifty-move and insufficient-material draws; the en passant rule for repetition keys; no 75-move or fivefold rule; random colour assignment; no clocks; resignation and agreement flows.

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
codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review branch feat/game-chess (git diff feat/phase2-integration...HEAD) according to docs/reviews/satranc.md. Report verified findings with file:line, severity, and a failing scenario."
```

Final report to the integration agent (no transcript):

```text
Track B Satranç — branch feat/game-chess @ <sha>
Tests: lint ok | typecheck ok | bun test <n pass/0 fail> | integration <n/0> | build+leak ok | e2e <n/0>
Codex: <n findings> → <fixed / rejected with reason>; follow-up: <none / result>
Variant decisions: docs/games/satranc.md#variant-decisions (<count>)
Shared-file requests: <none / list>
Open questions: <none / list>
```
