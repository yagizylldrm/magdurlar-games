# Phase 2 track F — İhaleli ve Eşli Batak (`ihaleli-batak, esli-batak`)

Standalone specification for one implementation session. Follow it exactly; it is enough without other planning input. If something is ambiguous, choose the simplest rule-conforming option, record it under "Variant decisions", and mention it in your report.

|               |                                                                                                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worktree      | `~/Coding_Stuff/mg-batak`                                                                                                                                                                |
| Branch        | `feat/game-batak` (based on `feat/phase2-integration`)                                                                                                                                   |
| Package       | `games/batak` (`@magdurlar/game-batak`), catalog id(s) `ihaleli-batak, esli-batak`                                                                                                       |
| Env track key | `batak` → compose project `mg-batak`                                                                                                                                                     |
| Ports         | Postgres 55446, Redis 56386, dev HTTP 8096 (edge 172.31.96.0/24)                                                                                                                         |
| Tests         | DB `magdurlar_batak_test` + Redis db 15 (own containers); e2e :18196 172.31.116.0/24; smoke :18296 172.31.126.0/24                                                                       |
| Depends on    | Track A1 card foundation, merged into `feat/phase2-integration` before this branch is created (CP1). Use `@magdurlar/shared/games/cards` and `apps/web/src/games/cards/*` **read-only**. |

## Files you own

| Track | Game package (src, test)    | Shared view contract        | Web                           | API int test          | e2e                | Docs                                           |
| ----- | --------------------------- | --------------------------- | ----------------------------- | --------------------- | ------------------ | ---------------------------------------------- |
| F     | `games/batak/{src,test}/**` | `shared/src/games/batak.ts` | `apps/web/src/games/batak/**` | `…/batak.int.test.ts` | `e2e/batak.e2e.ts` | `docs/games/batak.md`, `docs/reviews/batak.md` |

Everything else is owned by the integration agent (see `docs/phase2/PLAN.md` §2). The placeholder `games/batak/src/index.ts`, `apps/web/src/games/batak/board.tsx` and `options.tsx` are yours to replace; keep the marker constant in `index.ts`.

## Setup (once; works in fish, zsh or bash)

```sh
cd ~/Coding_Stuff/mg-batak
git status --short                          # must be clean
git merge --ff-only feat/phase2-integration   # no-op if the integration agent just created the branch
bun install --frozen-lockfile
bun run worktree:env batak               # fresh dev-only .env + .env.isolation; refuses to overwrite
bun run services                            # only mg-batak postgres + redis
docker compose ls                           # expect mg-batak; never touch other projects
bun test && bun run test:integration        # baseline must be green before you start
```

**Daily commands:**

- `bun test games/batak packages/shared`
- `bun run test:integration`
- `bun run dev`, then open http://localhost:8096
- `bun run test:e2e -- e2e/batak.e2e.ts`

Stop your services with `docker compose -p mg-batak -f compose.yaml -f compose.dev.yaml down`. Add `-v` only to wipe this track's own data. Never run Docker commands against another project name.

## Working rules and required tests

You implement one game track of Mağdurlar Games in your own worktree and branch. You work alone: other tracks run in parallel in other worktrees, and a separate integration agent owns every shared file.

**Read first:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/phase2/PLAN.md` §1–3 and §6–7, `packages/game-engine/src/{types,helpers,runtime,rng,testing}.ts`, `games/fixture/**` (reference implementation and tests), `apps/web/src/components/fixture-table.tsx`, `apps/web/src/games/common/*`, `apps/api/test/helpers/game-flow.ts`, `apps/api/test/game-flow.int.test.ts` and `e2e/helpers.ts`.

**Rules:**

- Edit only the files your track owns (PLAN §2). For anything else (dependencies, `bun.lock`, room or lobby pages, helpers, Docker, docs outside your two files), stop and send the integration agent a request with the reason.
- No new dependencies. TypeScript strict, no `any`, strict Zod objects for actions and config.
- Rules code is pure: no I/O, no `Date`, no `Math.random`, no `crypto`. All randomness comes from the injected `rng` in `setup`/`apply`. State is JSON-serializable, and the RNG state is never stored.
- Hidden information appears only in `projectForPlayer` for its owner. `EngineEvent` payloads stay server-side.
- `apps/web` never imports your game package; it imports only `@magdurlar/shared/games/batak`. Biome, the Vite server-only guard and the bundle leak check all enforce this.
- Rule rejection messages (`reject(code, message)`) are shown to players: Turkish, user-safe, and they never reveal hidden information. UI text is Turkish; code and comments are English.
- Work red-green-refactor and make small Conventional Commits. Never claim a test passed without running it.
- Do not push to `main`, merge into other branches, rebase or force-push. Do not touch production, Cloudflare or DNS. Run Docker only through the commands in PLAN §7, which use your own compose project.

**Contract:**

- `games/batak/src/index.ts` keeps the existing marker constant, exports the definition(s) built with `defineGame`, and sets `export const registration: readonly AnyGameDefinition[] = [def as unknown as AnyGameDefinition, …]`. That line is what makes the game available; `apps/api/test/production-games.test.ts` checks it against the catalog.
- `id`, `minPlayers` and `maxPlayers` equal the `GAME_CATALOG` entry, and `meta` is not set.
- The `configSchema` is strict, every key has a `.default(…)`, and the schema itself has `.default({…})`, so `{}` is valid.
- View, action and config input types live in `packages/shared/src/games/batak.ts`. `projectForPlayer`/`projectForSpectator` return exactly those types.
- The board is the default export of `apps/web/src/games/batak/board.tsx`, typed `(props: BoardProps) => JSX.Element`. It narrows `props.message.view` with a type guard, renders only the projection, and calls `props.onAction(body)` with the action body only (never a seat, user or session id). If the game has config, `options.tsx` (default export, `OptionsProps`) emits only keys the strict schema accepts. Both files already exist as placeholders and the registries are already wired.
- Boards: buttons with Turkish `aria-label`s (keyboard playable, no drag-only interactions), the `TurnIndicator` from `games/common` (keeps `data-testid="turn-indicator"`), `data-testid`/`data-card`/`data-tile` hooks for e2e, Tailwind classes with the existing felt/cream/brass tokens, no inline `style` (strict CSP), and `motion-safe:` for animations.

**Variant decisions:** every rule choice where Turkish practice varies (each "_Decision_" in your spec, plus any you have to make) goes in a **"Varyant kararları / Variant decisions"** section of `docs/games/batak.md`, with the reason, and is listed in your review brief. Do not leave a variant implicit in code.

**Required tests:**

- **Unit tests** (`games/batak/test`, run by `bun test`):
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
- **API integration tests** (`apps/api/test/games/batak.int.test.ts`, using `startTestServer({}, { rng: new SeededRng(n), socketRateLimit: { capacity: 500, refillPerSecond: 500 } })` and `startGame`/`assertPrivateDelivery` from `helpers/game-flow.ts`):
  - Each socket receives only its own projection. `assertPrivateDelivery` checks the addressed seat, the seat→user mapping, the session and strictly increasing versions.
  - For hidden-information games, also assert per version that a seat's private items never appear in another seat's push of the **same version**.
  - A scripted legal sequence is accepted and versions increase.
  - Out-of-turn, illegal, malformed, wrong-session and stale actions are rejected, and the version is unchanged.
  - The game reaches completion with an `outcome`, and the room returns to `WAITING`. If no short natural completion exists, use a config that shortens the game (§6) or a deterministic directed strategy. Do not write state into the database.
  - After a server restart mid-game (see "restart and reconnection" in `apps/api/test/game.int.test.ts`), `game:sync` returns the same projection and play continues.
- **e2e tests** (`e2e/batak.e2e.ts`, using `e2e/helpers.ts`):
  - Start the game through the UI with `createRoomAndStart` in two or four browser contexts.
  - Perform at least one legal action through the UI and see it reflected for the other player(s).
  - Call `ownGameMessages(player)` for every browser. It checks that every captured `game:state` push and `game:sync` reply was addressed to that browser's own seat and user id, with increasing versions.
  - For hidden-information games, pick specific versions from the returned messages and compare the private items of **that version** with what the page showed at that point (read the DOM right after observing that version). Assert that no other seat's private items or private field names appear in any captured payload. Do not compare only the final DOM state.

**Verify before reporting** (all with your isolation settings, PLAN §7): `bun run lint`, `bun run typecheck`, `bun test`, `bun run test:integration`, `bun run build` (includes the leak check), and `bun run test:e2e -- e2e/batak.e2e.ts`. Report the actual pass/fail counts.

**Review (exactly one Codex review, plus at most one follow-up):**

- Write `docs/reviews/batak.md`: scope (`git diff feat/phase2-integration...HEAD`), rules implemented, variant decisions, and focus areas (rule correctness, hidden information, validation completeness, purity, bundle separation, test gaps).
- Run the Codex command from PLAN §7. Verify each finding before fixing it, fix the confirmed ones, and re-run the affected tests. Run at most one follow-up review. Record each finding and its disposition in the review file.
- Then report to the integration agent: branch, head SHA, test counts, review findings with dispositions, any requests for shared-file changes, and open questions. Send no conversation transcript.

## Game specification: Batak: `games/batak`, ids `ihaleli-batak` (individual) and `esli-batak` (partners), 4 seats each

**Prerequisite:** A1 is merged. Reuse `@magdurlar/shared/games/cards` and `apps/web/src/games/cards/*` read-only, together with the engine's auction helpers.

**Rules (shared):**

- **Deal.** 52 cards, 13 each. The dealer is random first and then rotates (s → s+1).
- **Auction.** Uses `createAuction`, `validateBid` and `applyBid`.
  - Bidding starts at the seat after the dealer, in rotation. Each seat bids higher than the current bid or passes, and passing is final. Bids range from `minBid` to 13.
  - If everyone else passes, the last seat must bid at least the minimum (the engine already enforces this).
  - The highest bidder names the trump (koz) suit with `{type:"trump", suit}` and leads the first trick.
- **Play.**
  - Players must follow the led suit.
  - Following suit, a player must **beat** the highest card of that suit already in the trick if they can (_yükseltme zorunlu_).
  - Without the led suit, a player must play a trump if they have one, and must over-trump if a trump is already in the trick and they can beat it.
  - With neither, any card may be played.
  - Trump cannot be led until trump has been played in an earlier trick (_koz kırılmadan koz açılmaz_), unless the hand holds only trumps.
  - The highest trump wins the trick, otherwise the highest card of the led suit. The trick winner leads next.
- **Game.** Config `hands: 4|8|12`, default 8. The highest total wins (team total in eşli).

**İhaleli Batak:** `minBid` 5.

- If the bidder takes at least the bid, the bidder scores **+tricks taken**; otherwise **−bid**.
- Other players score +tricks taken.
- _Decision:_ no extra penalty for zero tricks.

**Eşli Batak:** partners 0 & 2 vs 1 & 3 (`assignTeams` → `oppositePartners`), `minBid` 7.

- If the bidding side's combined tricks are at least the bid, that side scores **+its tricks**; otherwise **−bid**.
- The defending side scores +its tricks.
- Per-seat scores are recorded for the side, and the outcome includes `teamScores`.

**Actions:** `{type:"bid", amount}`, `{type:"pass"}`, `{type:"trump", suit}`, `{type:"play", card}`.

**View:**

- Public: `variant`, `dealer`, `phase: "bidding"|"trump"|"playing"|"handOver"|"complete"`, `turn`, `auction {activeSeat, highestBid, highestSeat, passed}`, `contract {seat, bid}|null`, `trump: Suit|null`, `trumpBroken`, `trick: {seat, card}[]`, `leadSeat`, `lastTrick {cards, winner}|null`, `tricksWon[]`, `handCounts[]`, `scores[]`, `teamScores|null`, `handNumber`, `hands`.
- The player view adds `seat`, `hand` and `legalCards: CardCode[]`, computed server-side as a hint (the server re-validates every action).

**Board:** four seats placed around the table counter-clockwise, the current trick in the centre, an auction bar (bid buttons minBid–13 and Pas), a trump picker with the four suits, the hand as playing-card buttons with illegal cards disabled, and a score table.

**Acceptance:**

- The auction order, forced last bid and min/max limits for both variants.
- Must follow suit.
- Must beat when following.
- Must trump when void, and over-trump.
- Trump cannot be led before it is broken, except with an all-trump hand.
- Trick winner determination.
- Contract made and failed scoring for both variants.
- Partner totals.
- Hands never leak (non-interference).
- 52-card conservation.
- Seeded playouts finish for both ids.

---

**Termination:** guaranteed. Every hand is exactly 13 tricks after a finite auction (passing is final, and the forced last bid ends it), and the game has a fixed number of hands. Random playouts must finish under the cap.

**Variant decisions to document** (Batak rules vary by region):

- the minimum bid (5 for İhaleli, 7 for Eşli) up to 13;
- a forced bid by the last seat when everyone passes;
- the bidder names the trump after winning and leads first;
- the must-beat (yükseltme) rule when following suit;
- must trump and must over-trump when void;
- trump cannot be led until broken, except with an all-trump hand;
- contract scoring (+tricks if made, −bid if failed; defenders +tricks);
- no extra penalty for zero tricks;
- partner pooling in Eşli;
- random first dealer with rotation;
- hands 4/8/12;
- no redeal for weak hands.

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
codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review branch feat/game-batak (git diff feat/phase2-integration...HEAD) according to docs/reviews/batak.md. Report verified findings with file:line, severity, and a failing scenario."
```

Final report to the integration agent (no transcript):

```text
Track F İhaleli ve Eşli Batak — branch feat/game-batak @ <sha>
Tests: lint ok | typecheck ok | bun test <n pass/0 fail> | integration <n/0> | build+leak ok | e2e <n/0>
Codex: <n findings> → <fixed / rejected with reason>; follow-up: <none / result>
Variant decisions: docs/games/batak.md#variant-decisions (<count>)
Shared-file requests: <none / list>
Open questions: <none / list>
```
