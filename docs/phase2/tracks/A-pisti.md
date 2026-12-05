# Phase 2 track A — Pişti (`pisti`)

Standalone specification for one implementation session. Follow it exactly; it is enough without other planning input. If something is ambiguous, choose the simplest rule-conforming option, record it under "Variant decisions", and mention it in your report.

|                |                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Worktree       | `~/Coding_Stuff/mg-pisti`                                                                                                                        |
| Branch         | `feat/game-pisti` (based on `feat/phase2-integration`)                                                                                           |
| Package        | `games/pisti` (`@magdurlar/game-pisti`), catalog id(s) `pisti`                                                                                   |
| Env track key  | `pisti` → compose project `mg-pisti`                                                                                                             |
| Ports          | Postgres 55441, Redis 56381, dev HTTP 8091 (edge 172.31.91.0/24)                                                                                 |
| Tests          | DB `magdurlar_pisti_test` + Redis db 15 (own containers); e2e :18191 172.31.111.0/24; smoke :18291 172.31.121.0/24                               |
| Delivers first | **A1 card foundation** (see spec). Commit it on its own, then report the SHA to the integration agent immediately (CP1) and continue with Pişti. |

## Files you own

| Track | Game package (src, test)    | Shared view contract                                                  | Web                                                              | API int test                            | e2e                | Docs                                           |
| ----- | --------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------- | ------------------ | ---------------------------------------------- |
| A     | `games/pisti/{src,test}/**` | `shared/src/games/pisti.ts`, **`shared/src/games/cards.ts`** (+ test) | `apps/web/src/games/pisti/**`, **`apps/web/src/games/cards/**`** | `apps/api/test/games/pisti.int.test.ts` | `e2e/pisti.e2e.ts` | `docs/games/pisti.md`, `docs/reviews/pisti.md` |

Everything else is owned by the integration agent (see `docs/phase2/PLAN.md` §2). The placeholder `games/pisti/src/index.ts`, `apps/web/src/games/pisti/board.tsx` and `options.tsx` are yours to replace; keep the marker constant in `index.ts`.

## Setup (once; works in fish, zsh or bash)

```sh
cd ~/Coding_Stuff/mg-pisti
git status --short                          # must be clean
git merge --ff-only feat/phase2-integration   # picks up P0 (CP0); fails safely if the branch diverged
bun install --frozen-lockfile
bun run worktree:env pisti               # fresh dev-only .env + .env.isolation; refuses to overwrite
bun run services                            # only mg-pisti postgres + redis
docker compose ls                           # expect mg-pisti; never touch other projects
bun test && bun run test:integration        # baseline must be green before you start
```

**Daily commands:**

- `bun test games/pisti packages/shared`
- `bun run test:integration`
- `bun run dev`, then open http://localhost:8091
- `bun run test:e2e -- e2e/pisti.e2e.ts`

Stop your services with `docker compose -p mg-pisti -f compose.yaml -f compose.dev.yaml down`. Add `-v` only to wipe this track's own data. Never run Docker commands against another project name.

## Working rules and required tests

You implement one game track of Mağdurlar Games in your own worktree and branch. You work alone: other tracks run in parallel in other worktrees, and a separate integration agent owns every shared file.

**Read first:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/phase2/PLAN.md` §1–3 and §6–7, `packages/game-engine/src/{types,helpers,runtime,rng,testing}.ts`, `games/fixture/**` (reference implementation and tests), `apps/web/src/components/fixture-table.tsx`, `apps/web/src/games/common/*`, `apps/api/test/helpers/game-flow.ts`, `apps/api/test/game-flow.int.test.ts` and `e2e/helpers.ts`.

**Rules:**

- Edit only the files your track owns (PLAN §2). For anything else (dependencies, `bun.lock`, room or lobby pages, helpers, Docker, docs outside your two files), stop and send the integration agent a request with the reason.
- No new dependencies. TypeScript strict, no `any`, strict Zod objects for actions and config.
- Rules code is pure: no I/O, no `Date`, no `Math.random`, no `crypto`. All randomness comes from the injected `rng` in `setup`/`apply`. State is JSON-serializable, and the RNG state is never stored.
- Hidden information appears only in `projectForPlayer` for its owner. `EngineEvent` payloads stay server-side.
- `apps/web` never imports your game package; it imports only `@magdurlar/shared/games/pisti`. Biome, the Vite server-only guard and the bundle leak check all enforce this.
- Rule rejection messages (`reject(code, message)`) are shown to players: Turkish, user-safe, and they never reveal hidden information. UI text is Turkish; code and comments are English.
- Work red-green-refactor and make small Conventional Commits. Never claim a test passed without running it.
- Do not push to `main`, merge into other branches, rebase or force-push. Do not touch production, Cloudflare or DNS. Run Docker only through the commands in PLAN §7, which use your own compose project.

**Contract:**

- `games/pisti/src/index.ts` keeps the existing marker constant, exports the definition(s) built with `defineGame`, and sets `export const registration: readonly AnyGameDefinition[] = [def as unknown as AnyGameDefinition, …]`. That line is what makes the game available; `apps/api/test/production-games.test.ts` checks it against the catalog.
- `id`, `minPlayers` and `maxPlayers` equal the `GAME_CATALOG` entry, and `meta` is not set.
- The `configSchema` is strict, every key has a `.default(…)`, and the schema itself has `.default({…})`, so `{}` is valid.
- View, action and config input types live in `packages/shared/src/games/pisti.ts`. `projectForPlayer`/`projectForSpectator` return exactly those types.
- The board is the default export of `apps/web/src/games/pisti/board.tsx`, typed `(props: BoardProps) => JSX.Element`. It narrows `props.message.view` with a type guard, renders only the projection, and calls `props.onAction(body)` with the action body only (never a seat, user or session id). If the game has config, `options.tsx` (default export, `OptionsProps`) emits only keys the strict schema accepts. Both files already exist as placeholders and the registries are already wired.
- Boards: buttons with Turkish `aria-label`s (keyboard playable, no drag-only interactions), the `TurnIndicator` from `games/common` (keeps `data-testid="turn-indicator"`), `data-testid`/`data-card`/`data-tile` hooks for e2e, Tailwind classes with the existing felt/cream/brass tokens, no inline `style` (strict CSP), and `motion-safe:` for animations.

**Variant decisions:** every rule choice where Turkish practice varies (each "_Decision_" in your spec, plus any you have to make) goes in a **"Varyant kararları / Variant decisions"** section of `docs/games/pisti.md`, with the reason, and is listed in your review brief. Do not leave a variant implicit in code.

**Required tests:**

- **Unit tests** (`games/pisti/test`, run by `bun test`):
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
- **API integration tests** (`apps/api/test/games/pisti.int.test.ts`, using `startTestServer({}, { rng: new SeededRng(n), socketRateLimit: { capacity: 500, refillPerSecond: 500 } })` and `startGame`/`assertPrivateDelivery` from `helpers/game-flow.ts`):
  - Each socket receives only its own projection. `assertPrivateDelivery` checks the addressed seat, the seat→user mapping, the session and strictly increasing versions.
  - For hidden-information games, also assert per version that a seat's private items never appear in another seat's push of the **same version**.
  - A scripted legal sequence is accepted and versions increase.
  - Out-of-turn, illegal, malformed, wrong-session and stale actions are rejected, and the version is unchanged.
  - The game reaches completion with an `outcome`, and the room returns to `WAITING`. If no short natural completion exists, use a config that shortens the game (§6) or a deterministic directed strategy. Do not write state into the database.
  - After a server restart mid-game (see "restart and reconnection" in `apps/api/test/game.int.test.ts`), `game:sync` returns the same projection and play continues.
- **e2e tests** (`e2e/pisti.e2e.ts`, using `e2e/helpers.ts`):
  - Start the game through the UI with `createRoomAndStart` in two or four browser contexts.
  - Perform at least one legal action through the UI and see it reflected for the other player(s).
  - Call `ownGameMessages(player)` for every browser. It checks that every captured `game:state` push and `game:sync` reply was addressed to that browser's own seat and user id, with increasing versions.
  - For hidden-information games, pick specific versions from the returned messages and compare the private items of **that version** with what the page showed at that point (read the DOM right after observing that version). Assert that no other seat's private items or private field names appear in any captured payload. Do not compare only the final DOM state.

**Verify before reporting** (all with your isolation settings, PLAN §7): `bun run lint`, `bun run typecheck`, `bun test`, `bun run test:integration`, `bun run build` (includes the leak check), and `bun run test:e2e -- e2e/pisti.e2e.ts`. Report the actual pass/fail counts.

**Review (exactly one Codex review, plus at most one follow-up):**

- Write `docs/reviews/pisti.md`: scope (`git diff feat/phase2-integration...HEAD`), rules implemented, variant decisions, and focus areas (rule correctness, hidden information, validation completeness, purity, bundle separation, test gaps).
- Run the Codex command from PLAN §7. Verify each finding before fixing it, fix the confirmed ones, and re-run the affected tests. Run at most one follow-up review. Record each finding and its disposition in the review file.
- Then report to the integration agent: branch, head SHA, test counts, review findings with dispositions, any requests for shared-file changes, and open questions. Send no conversation transcript.

## Game specification: Pişti: `games/pisti`, id `pisti` (2–4 seats; 3 is rejected)

**A1 (deliver first and report the SHA):**

- `packages/shared/src/games/cards.ts`:
  - `Suit = "S"|"H"|"D"|"C"` (Maça, Kupa, Karo, Sinek) and `Rank = 2..14` (11 Vale/Bacak, 12 Kız, 13 Papaz, 14 As);
  - `CardCode` is the template literal `${Suit}${Rank}`;
  - `standardDeck(): CardCode[]` (52), `parseCard`, `cardCode`, `isCardCode`, `SUIT_LABEL`/`RANK_LABEL` (Turkish), `compareForHand` (sort by suit, then rank).
  - Unit tests: 52 unique cards, parse/format round trip.
- `apps/web/src/games/cards/playing-card.tsx`: an accessible card (a button or a static element), Turkish `aria-label` such as "Maça As", red and black suits on the felt theme, a face-down variant, `data-card`.
- Plus a `card-row.tsx` hand layout.

**Rules (canonical Turkish Pişti):**

- **Deck and seats.** 52 cards, 2 players, or 4 players with config `partners` (default `true`; with `false`, four individuals). `checkSeats` rejects 3 with "Pişti 2 veya 4 kişiyle oynanır."
- **Dealer.** The first dealer is chosen at random in `setup` (`rng.int(seatCount)`). After that the deal rotates deterministically: the next hand's dealer is `nextSeat(dealer)`. The dealer is stored in state and is public.
- **Deal.** Shuffle with `rng.shuffle`. Deal 4 cards to the table, 3 face down and the 4th face up on top, then 4 to each player. When every hand is empty and the stock is not, deal 4 to each player again (the table is not refilled).
- **Opening Vale (decision).** If the face-up top card of the opening table is a Vale, it is moved into the stock at a uniformly random position (`rng.int`) and the next stock card is turned up; repeat until the top card is not a Vale. The face-down cards are never inspected or swapped. This is documented in `docs/games/pisti.md` and covered by a test with a seeded deck that puts a Vale on top.
- **Play.** The seat after the dealer leads; play passes s → s+1. A player plays one card onto the pile. If its rank matches the top card, or it is a Vale (Jack), the player takes the whole pile. An empty pile can only receive a card; that is not a capture.
- **Pişti.** Taking a pile of exactly **one** card with a matching rank scores 10. A Vale on a single Vale scores 20. _Decision:_ a Vale taking a single non-Vale card is a plain capture, not a pişti. The opening table has four cards, so the first capture of a hand is never a pişti.
- **Final-play pişti (decision).** A pişti made with the **last card of the hand** (the final card of the last deal, when the stock and every hand are then empty) **does not score** as a pişti. It is a plain capture, and the capturer also takes nothing more, because the pile is then empty. Every earlier pişti, including those on the last deal, scores normally. Test both sides of this boundary.
- **End of hand.** Cards left on the table go to the last capturer, and that is not a pişti.
- **Hand scoring.**
  - Each As is 1 and each Vale is 1. Sinek 2 (♣2) is 2 and Karo 10 (♦10) is 3.
  - The majority of cards is worth 3. _Decision:_ a tie in card count awards nothing.
  - Pişti 10 each, Vale piştisi 20 each.
  - In partner mode, partners pool their captured cards and scores.
- **Game end.** Config `targetScore` is one of `51|101|151`, default **101**. Play hands until at least one side has ≥ target at the end of a hand. The higher side wins. _Decision:_ a tie at or above the target plays another hand.

**State and views:**

- Hidden: hands, the stock, the 3 face-down table cards and captured piles (only counts are public).
- Public view: `seatCount`, `partners`, `dealer`, `turn`, `tableTop: CardCode|null`, `tableCount`, `faceDownCount` (unrevealed cards still in the pile), `stockCount`, `handCounts[]`, `capturedCounts[]` (per side), `pistis[]` (per side, split into normal and Vale), `scores[]` (per side), `lastHand: {breakdown per side}|null`, `lastCapture: {seat, pisti: 0|10|20}|null`, `handNumber`.
- The player view adds `seat` and `hand: CardCode[]`.
- Action: `{type:"play", card: CardCode}`.

**Board:** the pile with its top card and a count, the player's hand as playing-card buttons, opponents' face-down counts, a score panel with a hand-end breakdown, and a polite announcement of "Pişti!".

**Acceptance:** matching-rank capture; Vale captures any pile; a pişti scores 10; a Vale pişti scores 20; Vale on a lone non-Vale is not a pişti; the 3 face-down cards stay hidden until they are captured and even then only counts are public; re-deals happen; the last capturer takes the remainder; all hand-scoring items including the majority tie; partner pooling; the 101 default target with 51 and 151 configurable, and tie continuation; random initial dealer and deterministic rotation; opening-Vale reshuffle; final-play pişti not scored; 2-player and 4-player (partners and individual) games complete; 52-card conservation at every step.

**Termination:** guaranteed. Every hand consumes all 52 cards, and every hand awards at least the fixed card points (Aces, Vales, ♣2, ♦10 = 13), so some side reaches the target in a bounded number of hands. Uniform random playouts must finish under the cap.

**Variant decisions to document:** the 101 default target and its options; random first dealer with rotation; the opening-Vale reshuffle; Vale on a lone non-Vale is not a pişti; final-play pişti not scored; a card-majority tie scores nothing; a tie at or above the target plays on; partner pooling; 4-player individual mode.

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
codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review branch feat/game-pisti (git diff feat/phase2-integration...HEAD) according to docs/reviews/pisti.md. Report verified findings with file:line, severity, and a failing scenario."
```

Final report to the integration agent (no transcript):

```text
Track A Pişti — branch feat/game-pisti @ <sha>
Tests: lint ok | typecheck ok | bun test <n pass/0 fail> | integration <n/0> | build+leak ok | e2e <n/0>
Codex: <n findings> → <fixed / rejected with reason>; follow-up: <none / result>
Variant decisions: docs/games/pisti.md#variant-decisions (<count>)
Shared-file requests: <none / list>
Open questions: <none / list>
```
