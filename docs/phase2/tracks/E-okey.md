# Phase 2 track E — Okey ve 101 Okey (`okey, okey-101`)

Standalone specification for one implementation session. Follow it exactly; it is enough without other planning input. If something is ambiguous, choose the simplest rule-conforming option, record it under "Variant decisions", and mention it in your report.

|               |                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Worktree      | `~/Coding_Stuff/mg-okey`                                                                                                                      |
| Branch        | `feat/game-okey` (based on `feat/phase2-integration`)                                                                                         |
| Package       | `games/okey` (`@magdurlar/game-okey`), catalog id(s) `okey, okey-101`                                                                         |
| Env track key | `okey` → compose project `mg-okey`                                                                                                            |
| Ports         | Postgres 55445, Redis 56385, dev HTTP 8095 (subnets edge 10.93.80.0/24, internal 10.93.81.0/24, hostdev 10.93.82.0/24)                        |
| Tests         | DB `magdurlar_okey_test` + Redis db 15 (own containers); e2e :18195 10.93.84.0/24 + 10.93.85.0/24; smoke :18295 10.93.88.0/24 + 10.93.89.0/24 |

## Files you own

| Track | Game package (src, test)   | Shared view contract       | Web                          | API int test         | e2e               | Docs                                         |
| ----- | -------------------------- | -------------------------- | ---------------------------- | -------------------- | ----------------- | -------------------------------------------- |
| E     | `games/okey/{src,test}/**` | `shared/src/games/okey.ts` | `apps/web/src/games/okey/**` | `…/okey.int.test.ts` | `e2e/okey.e2e.ts` | `docs/games/okey.md`, `docs/reviews/okey.md` |

Everything else is owned by the integration agent (see `docs/phase2/PLAN.md` §2). The placeholder `games/okey/src/index.ts`, `apps/web/src/games/okey/board.tsx` and `options.tsx` are yours to replace; keep the marker constant in `index.ts`.

## Setup (once; works in fish, zsh or bash)

```sh
cd ~/Coding_Stuff/mg-okey
git status --short                          # must be clean
git merge --ff-only feat/phase2-integration   # picks up P0 (CP0); fails safely if the branch diverged
bun install --frozen-lockfile
bun run worktree:env okey               # fresh dev-only .env + .env.isolation; refuses to overwrite
bun run services                            # only mg-okey postgres + redis
docker compose ls                           # expect mg-okey; never touch other projects
bun test && bun run test:integration        # baseline must be green before you start
```

**Daily commands:**

- `bun test games/okey packages/shared`
- `bun run test:integration`
- `bun run dev`, then open http://localhost:8095
- `bun run test:e2e -- e2e/okey.e2e.ts`

Stop your services with `docker compose -p mg-okey -f compose.yaml -f compose.dev.yaml down`. Add `-v` only to wipe this track's own data. Never run Docker commands against another project name.

## Working rules and required tests

You implement one game track of Mağdurlar Games in your own worktree and branch. You work alone: other tracks run in parallel in other worktrees, and a separate integration agent owns every shared file.

**Read first:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/phase2/PLAN.md` §1–3 and §6–7, `packages/game-engine/src/{types,helpers,runtime,rng,testing}.ts`, `games/fixture/**` (reference implementation and tests), `apps/web/src/components/fixture-table.tsx`, `apps/web/src/games/common/*`, `apps/api/test/helpers/game-flow.ts`, `apps/api/test/game-flow.int.test.ts` and `e2e/helpers.ts`.

**Rules:**

- Edit only the files your track owns (PLAN §2). For anything else (dependencies, `bun.lock`, room or lobby pages, helpers, Docker, docs outside your two files), stop and send the integration agent a request with the reason.
- No new dependencies. TypeScript strict, no `any`, strict Zod objects for actions and config.
- Rules code is pure: no I/O, no `Date`, no `Math.random`, no `crypto`. All randomness comes from the injected `rng` in `setup`/`apply`. State is JSON-serializable, and the RNG state is never stored.
- Hidden information appears only in `projectForPlayer` for its owner. `EngineEvent` payloads stay server-side.
- `apps/web` never imports your game package; it imports only `@magdurlar/shared/games/okey`. Biome, the Vite server-only guard and the bundle leak check all enforce this.
- Rule rejection messages (`reject(code, message)`) are shown to players: Turkish, user-safe, and they never reveal hidden information. UI text is Turkish; code and comments are English.
- Work red-green-refactor and make small Conventional Commits. Never claim a test passed without running it.
- Do not push to `main`, merge into other branches, rebase or force-push. Do not touch production, Cloudflare or DNS. Run Docker only through the commands in PLAN §7, which use your own compose project.

**Contract:**

- `games/okey/src/index.ts` keeps the existing marker constant, exports the definition(s) built with `defineGame`, and sets `export const registration: readonly AnyGameDefinition[] = [def as unknown as AnyGameDefinition, …]`. That line is what makes the game available; `apps/api/test/production-games.test.ts` checks it against the catalog.
- `id`, `minPlayers` and `maxPlayers` equal the `GAME_CATALOG` entry, and `meta` is not set.
- The `configSchema` is strict, every key has a `.default(…)`, and the schema itself has `.default({…})`, so `{}` is valid.
- View, action and config input types live in `packages/shared/src/games/okey.ts`. `projectForPlayer`/`projectForSpectator` return exactly those types.
- The board is the default export of `apps/web/src/games/okey/board.tsx`, typed `(props: BoardProps) => JSX.Element`. It narrows `props.message.view` with a type guard, renders only the projection, and calls `props.onAction(body)` with the action body only (never a seat, user or session id). If the game has config, `options.tsx` (default export, `OptionsProps`) emits only keys the strict schema accepts. Both files already exist as placeholders and the registries are already wired.
- Boards: buttons with Turkish `aria-label`s (keyboard playable, no drag-only interactions), the `TurnIndicator` from `games/common` (keeps `data-testid="turn-indicator"`), `data-testid`/`data-card`/`data-tile` hooks for e2e, Tailwind classes with the existing felt/cream/brass tokens, no inline `style` (strict CSP), and `motion-safe:` for animations.

**Variant decisions:** every rule choice where Turkish practice varies (each "_Decision_" in your spec, plus any you have to make) goes in a **"Varyant kararları / Variant decisions"** section of `docs/games/okey.md`, with the reason, and is listed in your review brief. Do not leave a variant implicit in code.

**Required tests:**

- **Unit tests** (`games/okey/test`, run by `bun test`):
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
- **API integration tests** (`apps/api/test/games/okey.int.test.ts`, using `startTestServer({}, { rng: new SeededRng(n), socketRateLimit: { capacity: 500, refillPerSecond: 500 } })` and `startGame`/`assertPrivateDelivery` from `helpers/game-flow.ts`):
  - Each socket receives only its own projection. `assertPrivateDelivery` checks the addressed seat, the seat→user mapping, the session and strictly increasing versions.
  - For hidden-information games, also assert per version that a seat's private items never appear in another seat's push of the **same version**.
  - A scripted legal sequence is accepted and versions increase.
  - Out-of-turn, illegal, malformed, wrong-session and stale actions are rejected, and the version is unchanged.
  - The game reaches completion with an `outcome`, and the room returns to `WAITING`. If no short natural completion exists, use a config that shortens the game (§6) or a deterministic directed strategy. Do not write state into the database.
  - After a server restart mid-game (see "restart and reconnection" in `apps/api/test/game.int.test.ts`), `game:sync` returns the same projection and play continues.
- **e2e tests** (`e2e/okey.e2e.ts`, using `e2e/helpers.ts`):
  - Start the game through the UI with `createRoomAndStart` in two or four browser contexts.
  - Perform at least one legal action through the UI and see it reflected for the other player(s).
  - Call `ownGameMessages(player)` for every browser. It checks that every captured `game:state` push and `game:sync` reply was addressed to that browser's own seat and user id, with increasing versions.
  - For hidden-information games, pick specific versions from the returned messages and compare the private items of **that version** with what the page showed at that point (read the DOM right after observing that version). Assert that no other seat's private items or private field names appear in any captured payload. Do not compare only the final DOM state.

**Verify before reporting** (all with your isolation settings, PLAN §7): `bun run lint`, `bun run typecheck`, `bun test`, `bun run test:integration`, `bun run build` (includes the leak check), and `bun run test:e2e -- e2e/okey.e2e.ts`. Report the actual pass/fail counts.

**Review (exactly one Codex review, plus at most one follow-up):**

- Write `docs/reviews/okey.md`: scope (`git diff feat/phase2-integration...HEAD`), rules implemented, variant decisions, and focus areas (rule correctness, hidden information, validation completeness, purity, bundle separation, test gaps).
- Run the Codex command from PLAN §7. Verify each finding before fixing it, fix the confirmed ones, and re-run the affected tests. Run at most one follow-up review. Record each finding and its disposition in the review file.
- Then report to the integration agent: branch, head SHA, test counts, review findings with dispositions, any requests for shared-file changes, and open questions. Send no conversation transcript.

## Game specification: Okey and 101 Okey: `games/okey`, ids `okey` and `okey-101` (4 seats each)

Deliver normal Okey first (E1, with its own tests green), then 101 (E2). Both share the tile, indicator and meld modules.

**Tiles:**

- 106 tiles: 4 colours (sarı, mavi, siyah, kırmızı) × 1–13 × 2, plus 2 sahte okey (false jokers).
- Ids 0–105, with colour, number and copy derivable from the id. Hidden tiles are simply not sent.
- **Gösterge (indicator):** drawn at random from the shuffled set (`rng`). If it is a false joker, redraw. The **okey** (wild tile) is the same colour with number + 1; 13 wraps to 1. False jokers stand for the okey's value.
- **Melds:**
  - A run is 3+ tiles of the same colour in consecutive numbers. 1 may follow 13 (12-13-1). No wrapping beyond that (13-1-2 is invalid).
  - A set is 3–4 tiles of the same number in different colours.
  - Okey tiles are wild in either.

**E1, normal Okey (`okey`):**

- **Deal.** The dealer is random at first and then rotates. The seat after the dealer gets 15 tiles, the others 14; the rest form the closed stock.
- **First turn.** The 15-tile player discards first without drawing.
- **Turn.** Draw from the stock **or** take the previous seat's last discard, then discard one tile.
- **Finishing.** A player declares a finish by discarding the 15th tile and submitting a grouping of the 14 that remain: valid melds, or **7 pairs** (two identical tiles; okey tiles wild).
- **Scoring.** Config `startingPoints: 20`, from options 10, 20 or 30; default 20.
  - When a player finishes, every other player loses 2.
  - ×2 if the final discard is an okey tile. ×2 if the finish is 7 pairs. These stack.
  - If the stock runs out with no finish, the hand is void and re-dealt.
  - _Decision:_ no gösterge-showing bonus and no other side rules.
- **Game end.** The game ends when any player reaches 0 or below. The highest points win; ties share the win.
- **Actions:** `{type:"draw", from:"stock"|"discard"}`, `{type:"discard", tile}`, `{type:"finish", discard: tile, groups: tile[][]}`.
- **Rack order** lives on the client (local state; buttons to sort by runs or pairs). There is no server action for it.

**E2, 101 Okey (`okey-101`):**

- **Config:** `pairs: boolean` (eşli; default **false**, partners opposite via `assignTeams`), `hands: 1|3|5|7|9|11` (default 5), `openThreshold: 101` (fixed, not configurable).
- **Deal.** The seat after the dealer gets 22 tiles, the others 21. That player starts by discarding only.
- **Turn.** Draw from the stock, then optional table actions, then discard. Alternatively take the previous seat's discard, but **only** in the same compound action that uses that tile, so taking it without using it is impossible:
  - `{type:"takeAndOpen", ...}`: opens using the tile;
  - `{type:"takeAndLayoff", ...}`: the player has already opened and lays the tile off.
- **Opening (açma).** The first meld lay-down must be either:
  - melds whose summed tile values are ≥ 101 (an okey counts as the tile it represents); or
  - ≥ 5 pairs (_çift açma_).
- **After opening.**
  - Players who opened with runs or sets may lay new runs or sets and add tiles to any run or set on the table (_işleme_).
  - Players who opened with pairs may lay new pairs and also add tiles to runs or sets.
  - Pairs cannot be extended.
  - _Decision:_ jokers on the table cannot be swapped back.
- **Finish.** Lay down all tiles and discard the last one. The player must have opened, possibly in that same turn: finishing in one turn without having opened earlier is _elden bitme_.
- **Penalties** (added to the score; lower totals are better):
  - Discarding a tile that could be laid off on the table (_işlek taş_) costs +101. The server checks this on every discard by a player who has opened.
  - Discarding an okey tile without finishing costs +101.
- **End of hand.**
  - The finisher scores −101.
  - An unopened player scores +202.
  - An opened player scores the sum of the tiles left in hand (an okey in hand counts 101), doubled if they opened with pairs.
  - If the finisher's last discard is an okey tile, every result is ×2 (finisher −202). _Elden bitme_ doubles again.
  - If the stock runs out, nobody gets −101 and everyone else scores as above.
- **Game.** After `hands` hands, the lowest total wins. In pairs mode the team total is used, and the GameOutcome includes `teamScores`.
- **Actions:**
  - `draw`, `discard`;
  - `open {melds: tile[][]}`, `layoff {tile, meldId}`, `layNew {melds}`;
  - `takeAndOpen {melds}`, `takeAndLayoff {meldId}`;
  - `finish {melds?, layoffs?, discard}`.
    The server re-validates everything.

**Views:**

- **Okey, public:** `variant`, `dealer`, `turn`, `phase` (`"draw"|"discard"`, etc.), `indicator`, `okey: {color, n}`, `stockCount`, `discards: tile[][]` per seat (face-up, public), `rackCounts[]`, `points[]`, `lastHand: {winner, how, deltas}|null`, `handNumber`.
- **101 adds:** `table: {id, owner, kind: "run"|"set"|"pairs", tiles}[]`, `opened: (null|"melds"|"pairs")[]`, `scores[]`, `teamScores|null`, `hands`.
- **Player view adds** `seat`, `rack: tile[]`, and `canTakeDiscard`, a hint computed server-side.

**Board:**

- A rack of two rows with tiles drawn in CSS (number plus colour, and a star for okey).
- Sort buttons ("Seri diz", "Çift diz"), click-to-select tiles, discard and draw targets.
- A "Bitir" flow that sends the client's current grouping; the server is authoritative.
- For 101: a table meld area, an Aç (open) dialog that shows the computed total and threshold, and lay-off by selecting a tile then a meld.

**Acceptance:**

- 106-tile conservation at every step.
- Indicator and okey derivation, including the 13 → 1 wrap and false-joker redraw.
- Run and set validation, including wild tiles, 12-13-1 valid and 13-1-2 invalid.
- 7-pairs finish.
- Okey scoring multipliers.
- 101:
  - an opening below 101 is rejected;
  - pair opening;
  - taking a discard without using it is rejected;
  - lay-off validity;
  - the işlek penalty;
  - all end-of-hand scoring cases, including ×2 stacking and stock exhaustion;
  - pairs-mode team totals.
- Racks are never visible to other seats (non-interference).
- 4-player games finish for both ids and both 101 modes.

**Termination:**

- **Okey** is **not** guaranteed: a hand that exhausts the stock is void and redealt with no score change, so uniform random play can loop forever. Random playouts check invariants only (106-tile conservation, rack sizes, discard rules) up to a cap. Completion is proven by:
  - (1) a **directed strategy**: a seat that can finish does, otherwise it discards a tile that is not in its best partial melds. Run it on a fixed seed list, and allow it to give up after a bounded number of voided hands, counting a give-up as a test failure only if it happens for more than a stated small fraction of seeds;
  - (2) **explicit completion scenarios** from hand-constructed states: a normal finish, a 7-pairs finish, a finish with an okey discard (stacked multipliers) and a stock-exhaustion void.
- **101** is guaranteed, because every hand ends by a finish or by stock exhaustion and the game has a fixed number of hands.
- The API integration test completes `okey` with `startingPoints: 10` (lowest), driven by a deterministic directed strategy using only legal actions from each seat's projection. If the seeded game does not finish within a bound, choose another seed and record it in the test.

**Variant decisions to document** (they vary widely between clubs; one section each for Okey and 101):

- **Okey:** indicator redraw on a false joker; 12-13-1 allowed and 13-1-2 not; finish scoring (−2 for every other player, ×2 for an okey discard, ×2 for 7 pairs, stacking); a stock-exhaustion void with redeal; no gösterge bonus or side rules; starting points 10/20/30, with the game ending at ≤ 0.
- **101:** the fixed threshold of 101; ≥ 5 pairs for a pair opening; who may extend which melds; jokers on the table not swappable; taking a discard only together with using it; the işlek and okey-discard penalties (+101); end-of-hand scoring including ×2 stacking and _elden bitme_; scoring on stock exhaustion; team totals in pairs mode; hands 1/3/5/7/9/11.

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
codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review branch feat/game-okey (git diff feat/phase2-integration...HEAD) according to docs/reviews/okey.md. Report verified findings with file:line, severity, and a failing scenario."
```

Final report to the integration agent (no transcript):

```text
Track E Okey ve 101 Okey — branch feat/game-okey @ <sha>
Tests: lint ok | typecheck ok | bun test <n pass/0 fail> | integration <n/0> | build+leak ok | e2e <n/0>
Codex: <n findings> → <fixed / rejected with reason>; follow-up: <none / result>
Variant decisions: docs/games/okey.md#variant-decisions (<count>)
Shared-file requests: <none / list>
Open questions: <none / list>
```
