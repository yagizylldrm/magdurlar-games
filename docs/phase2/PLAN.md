# Mağdurlar Games — Phase 2 master plan: eight production games in parallel

Approved 2026-12-06, with corrections applied: the Vite guard scope, Pişti defaults and edge rules, chess repetition and draw variants, bounded playouts, generated per-worktree credentials, smoke isolation, identity- and version-aware realtime checks, and documented variant decisions. P0 is implemented on `feat/phase2-integration`.

**Goal:** add the eight catalog games as server-authoritative `GameDefinition`s with web boards. Up to six independent implementation sessions run in parallel, each in its own worktree and branch, with conflict-free merges and private hidden information. Each worker needs only its track file: `docs/phase2/tracks/<X>-<pkg>.md`.

**Architecture:** unchanged from Phase 1. No blocker was found: the engine contract (`packages/game-engine/src/types.ts`) covers every game. P0 only added seams (registry, shared view contracts, web board registry, lobby options, test helpers, isolation tooling), so tracks never edit shared files.

---

## 1. Master implementation plan

| Step                               | Owner                      | Branch / worktree                                                          | Starts when                      | Output                                                                 |
| ---------------------------------- | -------------------------- | -------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| P0 Integration seams               | Integration agent (Sonnet) | `feat/phase2-integration` @ `../mg-integration` (new)                      | Plan approved                    | Scaffolding, seams, docs/phase2 specs, green full suite                |
| A Pişti (A1 card foundation first) | Worker A                   | `feat/game-pisti` @ `../mg-pisti` (add a worktree for the existing branch) | P0 merged into the track         | `games/pisti`, board, tests                                            |
| B Satranç                          | Worker B                   | `feat/game-chess` @ `../mg-chess`                                          | P0                               | `games/satranc`                                                        |
| C Tavla                            | Worker C                   | `feat/game-backgammon` @ `../mg-backgammon`                                | P0                               | `games/tavla`                                                          |
| D Türk Daması                      | Worker D                   | `feat/game-draughts` @ `../mg-draughts`                                    | P0                               | `games/dama`                                                           |
| E Okey + 101                       | Worker E                   | `feat/game-okey` @ `../mg-okey`                                            | P0                               | `games/okey` (2 definitions)                                           |
| F Batak (İhaleli + Eşli)           | Worker F                   | `feat/game-batak` @ `../mg-batak` (new, created after A1 lands)            | A1 merged into integration       | `games/batak` (2 definitions)                                          |
| INT merges and final review        | Integration agent          | `feat/phase2-integration`                                                  | Each track is green and reviewed | Merged branch, full suite, final Codex review, PR to main (not merged) |

**Per-game architecture (same for every track):**

- **Rules:** `games/<pkg>` has the pure rules. It depends only on `@magdurlar/game-engine`, `@magdurlar/shared` and `zod`, and exports `registration: readonly AnyGameDefinition[]`.
- **Registration:** P0 wires every package's `registration` into `apps/api/src/games/production-games.ts`. A game becomes available as soon as its package exports a non-empty registration, with no shared-file edit.
- **View contracts:** `packages/shared/src/games/<pkg>.ts` holds the player and spectator view types and action input types, and nothing secret. It is imported as `@magdurlar/shared/games/<pkg>`. The game annotates its `projectFor*` return types with them, so any drift breaks typecheck. The web board imports the same types.
- **Board:** `apps/web/src/games/<pkg>/board.tsx` (default export, lazy-loaded) and an optional `options.tsx` for room-creation config. Both are wired by P0's registries.
- **Tests:**
  - Unit tests in `games/<pkg>/test`.
  - API integration tests in `apps/api/test/games/<pkg>.int.test.ts`.
  - Browser tests in `e2e/<pkg>.e2e.ts`.
  - The rules as implemented go in `docs/games/<pkg>.md`. Each track's review brief goes in `docs/reviews/<pkg>.md`.

**Reuse, and only this much:**

- Engine helpers that already exist: `nextSeat`, `rotation`, `oppositePartners`, `teamTotals`, `leaders`, `toRecord`, and the auction helpers `createAuction`, `validateBid`, `applyBid` and `auctionActiveSeat`. Batak uses the auction helpers. Okey and Batak use the team helpers.
- `rng.shuffle` and `rng.int` for every random draw.
- `testing.ts`: `SeededRng`, `findKeyPaths` and `assertJsonRoundTrip`.
- Card foundation (track A1, reused by F):
  - `packages/shared/src/games/cards.ts`: card codes, deck and Turkish labels.
  - `apps/web/src/games/cards/playing-card.tsx`.
- No shared board-grid, tile or dice abstractions. Chess, Dama, Tavla and Okey each keep their own small rendering code.

**Cross-cutting decisions (for all games):**

- **Seat order.** Play goes from seat s to seat s+1 (`nextSeat`). Boards draw seat s+1 to the player's right, so play moves counter-clockwise on screen, as is customary in Turkey. Partners sit opposite (`oppositePartners`: 0 & 2 vs 1 & 3).
- **Rule rejections.** `reject()` messages reach the client, so they must be **Turkish and user-safe**, and must never reveal hidden information.
- **Resign and draw outside your turn.** Any action that may come off-turn (resign, draw offer or answer) requires `activeSeats` to return **both** seats while the game is live. `validate` then enforces turn order for moves and returns `NOT_YOUR_TURN` otherwise.
- **No clocks or turn timers.** The engine has no clock, and an idle player is handled by the existing room idle rules. This is documented as a known limitation.
- **Spectators.** Every game implements `projectForSpectator`, which returns public data only, even though there is no spectator UI yet.
- **No new runtime dependencies** in any track: no chess libraries, and no UI libraries for drag-and-drop or cards. If one is truly needed, the worker stops and asks the integration agent, because `bun.lock` is integration-owned.
- **Boards.**
  - Interaction is click-to-select then click-target. Every control is a `<button>` with a Turkish `aria-label`, so everything works from the keyboard and nothing relies on dragging.
  - Use Tailwind classes and the existing tokens (felt / cream / brass). Avoid inline `style` attributes because of the strict CSP.
  - Respect `prefers-reduced-motion`.
  - Keep `data-testid="turn-indicator"`, and make hand and rack items testable through `data-testid` and `data-card` / `data-tile`.

---

## 2. File ownership matrix

**Integration agent only** (workers must never edit these; to change one, send a request with the reason):

- Root files: `package.json`, `bun.lock`, `bunfig.toml`, `biome.json`, `compose*.yaml`, `playwright.config.ts`, `.env.example`, `.github/**`, `infrastructure/**` (including the isolation scripts).
- `apps/api/package.json`, `apps/api/src/**` (including `app.ts` and `games/production-games.ts`), and `apps/api/test/helpers/**`, and the existing API tests (`apps/api/test/*.test.ts`).
- `apps/web/package.json`, `apps/web/tsconfig.json`, `vite.config.ts`, `apps/web/vite/**`, `apps/web/src/pages/**`, `apps/web/src/lib/**`, `apps/web/src/components/**`, `apps/web/src/games/{boards.ts,options.ts,common/**}`.
- `packages/{game-engine,database,config}/**`, plus these files in `packages/shared`: `package.json`, `src/index.ts`, and every existing `src/*.ts`.
- `games/fixture/**`, and every `games/*/package.json` and `games/*/tsconfig.json`.
- `e2e/helpers.ts`, `e2e/platform.e2e.ts`, `e2e/tsconfig.json`.
- `docs/{ARCHITECTURE,SECURITY,DECISIONS,HANDOFF,TASKS,PLAN,REVIEW}.md`, `docs/phase2/**`, `AGENTS.md`, `CLAUDE.md`.

**Track-owned** (only that track creates or edits these):

| Track | Game package (src, test)      | Shared view contract                                                  | Web                                                              | API int test                            | e2e                  | Docs                                               |
| ----- | ----------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------- | -------------------- | -------------------------------------------------- |
| A     | `games/pisti/{src,test}/**`   | `shared/src/games/pisti.ts`, **`shared/src/games/cards.ts`** (+ test) | `apps/web/src/games/pisti/**`, **`apps/web/src/games/cards/**`** | `apps/api/test/games/pisti.int.test.ts` | `e2e/pisti.e2e.ts`   | `docs/games/pisti.md`, `docs/reviews/pisti.md`     |
| B     | `games/satranc/{src,test}/**` | `shared/src/games/satranc.ts`                                         | `apps/web/src/games/satranc/**`                                  | `…/satranc.int.test.ts`                 | `e2e/satranc.e2e.ts` | `docs/games/satranc.md`, `docs/reviews/satranc.md` |
| C     | `games/tavla/{src,test}/**`   | `shared/src/games/tavla.ts`                                           | `apps/web/src/games/tavla/**`                                    | `…/tavla.int.test.ts`                   | `e2e/tavla.e2e.ts`   | `docs/games/tavla.md`, `docs/reviews/tavla.md`     |
| D     | `games/dama/{src,test}/**`    | `shared/src/games/dama.ts`                                            | `apps/web/src/games/dama/**`                                     | `…/dama.int.test.ts`                    | `e2e/dama.e2e.ts`    | `docs/games/dama.md`, `docs/reviews/dama.md`       |
| E     | `games/okey/{src,test}/**`    | `shared/src/games/okey.ts`                                            | `apps/web/src/games/okey/**`                                     | `…/okey.int.test.ts`                    | `e2e/okey.e2e.ts`    | `docs/games/okey.md`, `docs/reviews/okey.md`       |
| F     | `games/batak/{src,test}/**`   | `shared/src/games/batak.ts`                                           | `apps/web/src/games/batak/**`                                    | `…/batak.int.test.ts`                   | `e2e/batak.e2e.ts`   | `docs/games/batak.md`, `docs/reviews/batak.md`     |

- Track F treats A's `cards.ts` and `cards/**` as read-only. It asks the integration agent for any change, and the integration agent coordinates with A.
- Placeholder files that P0 creates inside a track's directories (`board.tsx`, `options.tsx`, `src/index.ts`) belong to that track from then on.

---

## 3. Dependencies and merge order

```
P0 ──ff──▶ A, B, C, D, E (start in parallel)
A1 (cards foundation: cards.ts + playing-card.tsx + tests) ──merge──▶ integration ──branch──▶ F starts
Track done (green + Codex review closed) ──▶ integration merges (--no-ff), runs CP gate
```

- **CP0:** P0 is merged on `feat/phase2-integration` and the full suite passes. The workers then run `git merge --ff-only feat/phase2-integration` in their worktrees. The branches have no commits of their own yet, so the fast-forward is clean.
- **CP1:** worker A reports the A1 commit SHA. The integration agent merges A1, then creates `feat/game-batak` from the integration HEAD and the `../mg-batak` worktree.
- **CP2 (one per track):** the merge order follows readiness, with a preferred tie-break of **A → B → D → C → F → E** (smallest and most foundational first, largest last). After each merge the integration agent runs:
  - lint, typecheck, `bun test`, `test:integration`, build plus the leak check;
  - that game's e2e spec plus `platform.e2e.ts`.
    Tracks touch disjoint files, so merges should be conflict-free. Any conflict means an ownership violation: send it back to the track.
- **Mid-track refresh:** a track may `git merge feat/phase2-integration` to pick up other tracks' work. It never rebases (no force-push).
- **CP3, the final gate:** full suite, smoke, all e2e specs, then the final Codex integration review (section 8, at most 2 follow-up rounds per CLAUDE.md). Then update the docs, push, and open a PR from `feat/phase2-integration` to `main`. **Do not merge it; the operator decides.**

---

## 4. P0 integration step (done; see `docs/HANDOFF.md` for the commit)

P0 added the shared seams so tracks never edit shared files:

1. **Six package scaffolds** `games/{pisti,satranc,tavla,dama,okey,batak}` (`@magdurlar/game-<dir>`), each exporting its marker `__MAGDURLAR_GAME_<DIR>__` and an empty `registration`.
2. **Registry seam:** `apps/api/src/games/production-games.ts` flattens every package's `registration`, and `app.ts` registers it. `apps/api/test/production-games.test.ts` checks:
   - catalog parity (ids, `minPlayers`/`maxPlayers`, no `meta`, no duplicates, no fixture);
   - that the production registry accepts the definitions;
   - that every `games/*` package is wired in;
   - that Biome restricts every server-only package for web and shared code.
3. **Shared contract seam:** the `@magdurlar/shared/games/*` export (`packages/shared/src/games/`).
4. **Server-only enforcement:**
   - **Biome:** `noRestrictedImports` for `apps/web/**` **and** `packages/shared/**` covering the engine (and `/testing`), the database and all seven game packages.
   - **Leak scan:** `check-engine-leak.ts` matches any `__MAGDURLAR_GAME_*__`/`__MAGDURLAR_SERVER_ONLY__` marker in `dist`. It also fails if `apps/web` or `packages/shared` declares a server-only workspace dependency.
   - **Vite guard:** `apps/web/vite/server-only-guard.ts` (plugin `magdurlar:server-only-guard`) fails the build when a module **resolves** (after symlinks and aliases) to an absolute path inside `<repo>/games`, `<repo>/packages/game-engine` or `<repo>/packages/database`. Browser-side game code (`apps/web/src/games`, `packages/shared/src/games`), look-alike directories (`games-extra`, `game-engine-ui`), and bare, relative or virtual ids are not blocked. Positive and negative unit tests are in `apps/web/vite/server-only-guard.test.ts`. A real build that imports the engine by relative path fails (verified manually in P0).
5. **Docker and compose:** both Dockerfiles copy every game `package.json`, and `compose.dev.yaml` bind-mounts every game's `src` into the dev API.
6. `bun.lock` updated.
7. **Web seams:**
   - `apps/web/src/games/common/{types.ts,turn-indicator.tsx,board-boundary.tsx}`;
   - the `boards.ts`/`options.ts` lazy registries;
   - a placeholder `board.tsx`/`options.tsx` per package;
   - `room.tsx` renders the board by `message.gameId` (falling back to the fixture table);
   - `lobby.tsx` renders the options component and sends `gameConfig`;
   - `FixtureTable` uses `TurnIndicator`.
8. **Error text:** `errors.ts` already passes server messages through for codes without an override; no change was needed.
9. **Test helpers:**
   - `apps/api/test/helpers/game-flow.ts`, with `apps/api/test/game-flow.int.test.ts` exercising it on the fixture game;
   - `e2e/helpers.ts` (`platform.e2e.ts` refactored onto it; it now derives "Yakında" from `/api/games` and checks projection identity and versions with `ownGameMessages`).
10. **Isolation tooling:** `worktree-env.sh` (`bun run worktree:env`), `compose-dev.sh` (behind `dev`/`services`), and the `lib/isolation.sh` preflight plus `lib/subnet-overlap.ts` (with a test) used by `e2e.sh` and `smoke.sh`. Since CP1 every isolated network uses a fixed /24 from `lib/subnets.ts` (see §7 "Networks").
11. **Docs:** this plan, `docs/phase2/tracks/*.md`, `docs/phase2/INTEGRATION.md`, plus updates to ARCHITECTURE, SECURITY, DECISIONS (D13), TASKS and HANDOFF.

---

## 5. Worker task specifications

Each track has a standalone file under `docs/phase2/tracks/` that combines the shared brief (§5.0), its game spec, §6 and the relevant part of §7 with concrete values. The track files are what workers follow. The integration agent keeps them consistent with this plan.

### 5.0 Brief shared by all workers

You implement one game track of Mağdurlar Games in your own worktree and branch. You work alone: other tracks run in parallel in other worktrees, and a separate integration agent owns every shared file.

**Read first:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/phase2/PLAN.md` §1–3 and §6–7, `packages/game-engine/src/{types,helpers,runtime,rng,testing}.ts`, `games/fixture/**` (reference implementation and tests), `apps/web/src/components/fixture-table.tsx`, `apps/web/src/games/common/*`, `apps/api/test/helpers/game-flow.ts`, `apps/api/test/game-flow.int.test.ts` and `e2e/helpers.ts`.

**Rules:**

- Edit only the files your track owns (PLAN §2). For anything else (dependencies, `bun.lock`, room or lobby pages, helpers, Docker, docs outside your two files), stop and send the integration agent a request with the reason.
- No new dependencies. TypeScript strict, no `any`, strict Zod objects for actions and config.
- Rules code is pure: no I/O, no `Date`, no `Math.random`, no `crypto`. All randomness comes from the injected `rng` in `setup`/`apply`. State is JSON-serializable, and the RNG state is never stored.
- Hidden information appears only in `projectForPlayer` for its owner. `EngineEvent` payloads stay server-side.
- `apps/web` never imports your game package; it imports only `@magdurlar/shared/games/<pkg>`. Biome, the Vite server-only guard and the bundle leak check all enforce this.
- Rule rejection messages (`reject(code, message)`) are shown to players: Turkish, user-safe, and they never reveal hidden information. UI text is Turkish; code and comments are English.
- Work red-green-refactor and make small Conventional Commits. Never claim a test passed without running it.
- Do not push to `main`, merge into other branches, rebase or force-push. Do not touch production, Cloudflare or DNS. Run Docker only through the commands in PLAN §7, which use your own compose project.

**Contract:**

- `games/<pkg>/src/index.ts` keeps the existing marker constant, exports the definition(s) built with `defineGame`, and sets `export const registration: readonly AnyGameDefinition[] = [def as unknown as AnyGameDefinition, …]`. That line is what makes the game available; `apps/api/test/production-games.test.ts` checks it against the catalog.
- `id`, `minPlayers` and `maxPlayers` equal the `GAME_CATALOG` entry, and `meta` is not set.
- The `configSchema` is strict, every key has a `.default(…)`, and the schema itself has `.default({…})`, so `{}` is valid.
- View, action and config input types live in `packages/shared/src/games/<pkg>.ts`. `projectForPlayer`/`projectForSpectator` return exactly those types.
- The board is the default export of `apps/web/src/games/<pkg>/board.tsx`, typed `(props: BoardProps) => JSX.Element`. It narrows `props.message.view` with a type guard, renders only the projection, and calls `props.onAction(body)` with the action body only (never a seat, user or session id). If the game has config, `options.tsx` (default export, `OptionsProps`) emits only keys the strict schema accepts. Both files already exist as placeholders and the registries are already wired.
- Boards: buttons with Turkish `aria-label`s (keyboard playable, no drag-only interactions), the `TurnIndicator` from `games/common` (keeps `data-testid="turn-indicator"`), `data-testid`/`data-card`/`data-tile` hooks for e2e, Tailwind classes with the existing felt/cream/brass tokens, no inline `style` (strict CSP), and `motion-safe:` for animations.

**Variant decisions:** every rule choice where Turkish practice varies (each "_Decision_" in your spec, plus any you have to make) goes in a **"Varyant kararları / Variant decisions"** section of `docs/games/<pkg>.md`, with the reason, and is listed in your review brief. Do not leave a variant implicit in code.

**Required tests:**

- **Unit tests** (`games/<pkg>/test`, run by `bun test`):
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
- **API integration tests** (`apps/api/test/games/<pkg>.int.test.ts`, using `startTestServer({}, { rng: new SeededRng(n), socketRateLimit: { capacity: 500, refillPerSecond: 500 } })` and `startGame`/`assertPrivateDelivery` from `helpers/game-flow.ts`):
  - Each socket receives only its own projection. `assertPrivateDelivery` checks the addressed seat, the seat→user mapping, the session and strictly increasing versions.
  - For hidden-information games, also assert per version that a seat's private items never appear in another seat's push of the **same version**.
  - A scripted legal sequence is accepted and versions increase.
  - Out-of-turn, illegal, malformed, wrong-session and stale actions are rejected, and the version is unchanged.
  - The game reaches completion with an `outcome`, and the room returns to `WAITING`. If no short natural completion exists, use a config that shortens the game (§6) or a deterministic directed strategy. Do not write state into the database.
  - After a server restart mid-game (see "restart and reconnection" in `apps/api/test/game.int.test.ts`), `game:sync` returns the same projection and play continues.
- **e2e tests** (`e2e/<pkg>.e2e.ts`, using `e2e/helpers.ts`):
  - Start the game through the UI with `createRoomAndStart` in two or four browser contexts.
  - Perform at least one legal action through the UI and see it reflected for the other player(s).
  - Call `ownGameMessages(player)` for every browser. It checks that every captured `game:state` push and `game:sync` reply was addressed to that browser's own seat and user id, with increasing versions.
  - For hidden-information games, pick specific versions from the returned messages and compare the private items of **that version** with what the page showed at that point (read the DOM right after observing that version). Assert that no other seat's private items or private field names appear in any captured payload. Do not compare only the final DOM state.

**Verify before reporting** (all with your isolation settings, PLAN §7): `bun run lint`, `bun run typecheck`, `bun test`, `bun run test:integration`, `bun run build` (includes the leak check), and `bun run test:e2e -- e2e/<pkg>.e2e.ts`. Report the actual pass/fail counts.

**Review (exactly one Codex review, plus at most one follow-up):**

- Write `docs/reviews/<pkg>.md`: scope (`git diff feat/phase2-integration...HEAD`), rules implemented, variant decisions, and focus areas (rule correctness, hidden information, validation completeness, purity, bundle separation, test gaps).
- Run the Codex command from PLAN §7. Verify each finding before fixing it, fix the confirmed ones, and re-run the affected tests. Run at most one follow-up review. Record each finding and its disposition in the review file.
- Then report to the integration agent: branch, head SHA, test counts, review findings with dispositions, any requests for shared-file changes, and open questions. Send no conversation transcript.

### 5.A Pişti: `games/pisti`, id `pisti` (2–4 seats; 3 is rejected)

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

### 5.B Satranç: `games/satranc`, id `satranc` (2 seats)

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

### 5.C Tavla: `games/tavla`, id `tavla` (2 seats)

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

### 5.D Türk Daması: `games/dama`, id `dama` (2 seats)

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

### 5.E Okey and 101 Okey: `games/okey`, ids `okey` and `okey-101` (4 seats each)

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

### 5.F Batak: `games/batak`, ids `ihaleli-batak` (individual) and `esli-batak` (partners), 4 seats each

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

---

## 6. Shared interfaces and integration requirements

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

---

## 7. Worktrees and isolated testing

**Worktrees** (all exist except Batak, which is created at CP1; never delete or recreate them):

| Track | Worktree                        | Branch                    | Env track key |
| ----- | ------------------------------- | ------------------------- | ------------- |
| INT   | `~/Coding_Stuff/mg-integration` | `feat/phase2-integration` | `int`         |
| A     | `~/Coding_Stuff/mg-pisti`       | `feat/game-pisti`         | `pisti`       |
| B     | `~/Coding_Stuff/mg-chess`       | `feat/game-chess`         | `satranc`     |
| C     | `~/Coding_Stuff/mg-backgammon`  | `feat/game-backgammon`    | `tavla`       |
| D     | `~/Coding_Stuff/mg-draughts`    | `feat/game-draughts`      | `dama`        |
| E     | `~/Coding_Stuff/mg-okey`        | `feat/game-okey`          | `okey`        |
| F     | `~/Coding_Stuff/mg-batak` (CP1) | `feat/game-batak` (CP1)   | `batak`       |

**Isolation table** (generated by `infrastructure/scripts/worktree-env.sh`; n = 0 for INT, 1–6 for A–F):

| Track | Compose project (dev/services) | Postgres | Redis | Dev HTTP | Dev edge subnet | Test DB · Redis db          | e2e port · subnet · project prefix     | smoke port · subnet · project prefix     |
| ----- | ------------------------------ | -------- | ----- | -------- | --------------- | --------------------------- | -------------------------------------- | ---------------------------------------- |
| INT   | mg-int                         | 55440    | 56380 | 8090     | 10.93.0.0/24    | magdurlar_int_test · 15     | 18190 · 10.93.4.0/24 · mg-int-e2e      | 18290 · 10.93.8.0/24 · mg-int-smoke      |
| A     | mg-pisti                       | 55441    | 56381 | 8091     | 10.93.16.0/24   | magdurlar_pisti_test · 15   | 18191 · 10.93.20.0/24 · mg-pisti-e2e   | 18291 · 10.93.24.0/24 · mg-pisti-smoke   |
| B     | mg-satranc                     | 55442    | 56382 | 8092     | 10.93.32.0/24   | magdurlar_satranc_test · 15 | 18192 · 10.93.36.0/24 · mg-satranc-e2e | 18292 · 10.93.40.0/24 · mg-satranc-smoke |
| C     | mg-tavla                       | 55443    | 56383 | 8093     | 10.93.48.0/24   | magdurlar_tavla_test · 15   | 18193 · 10.93.52.0/24 · mg-tavla-e2e   | 18293 · 10.93.56.0/24 · mg-tavla-smoke   |
| D     | mg-dama                        | 55444    | 56384 | 8094     | 10.93.64.0/24   | magdurlar_dama_test · 15    | 18194 · 10.93.68.0/24 · mg-dama-e2e    | 18294 · 10.93.72.0/24 · mg-dama-smoke    |
| E     | mg-okey                        | 55445    | 56385 | 8095     | 10.93.80.0/24   | magdurlar_okey_test · 15    | 18195 · 10.93.84.0/24 · mg-okey-e2e    | 18295 · 10.93.88.0/24 · mg-okey-smoke    |
| F     | mg-batak                       | 55446    | 56386 | 8096     | 10.93.96.0/24   | magdurlar_batak_test · 15   | 18196 · 10.93.100.0/24 · mg-batak-e2e  | 18296 · 10.93.104.0/24 · mg-batak-smoke  |

The main checkout's stack (project `magdurlar`, 8080/55432/56379) is never touched by any track.

**Networks (since CP1).** Every network of every isolated stack has a fixed /24 in `10.93.0.0/16`, computed by `infrastructure/scripts/lib/subnets.ts`: third octet = track × 16 + kind × 4 + network, with track n as above (15 = defaults for the main checkout and CI), kind dev 0 / e2e 1 / smoke 2, and network edge 0 / internal 1 / hostdev 2. Example: Tavla's e2e internal network is `10.93.53.0/24`. `compose.isolated.yaml` (internal) and `compose.dev.isolated.yaml` (hostdev) pin them; `compose-dev.sh` adds both in linked worktrees, and `e2e.sh`/`smoke.sh` add the first. Nothing is left to Docker's default pools (172.17–31.0.0/16, then 192.168.0.0/16 in /20 blocks), which other projects share and which overlap the LAN (192.168.1.0/24); before CP1 an e2e run's internal network took all of 172.31.0.0/16. The preflight refuses any subnet that overlaps an existing Docker network **or a host route** (LAN, VPN; `netstat -rn`).
The main dev stack is unchanged: its `compose.yaml` defaults say edge 172.31.89.0/24, but the running `magdurlar_edge` network is actually 172.26.0.0/16 (created before the ipam block existed; the main `.env` sets no `EDGE_SUBNET`), with `hostdev` 172.24.0.0/16 and `internal` 172.25.0.0/16. Do not recreate it from a worktree.

**Disk and heavy runs (since CP1).** `e2e.sh` and `smoke.sh` (1) take a cross-worktree lock (`~/.cache/magdurlar/docker-heavy.lock`, owner pid recorded, stale locks taken over, waits up to `HEAVY_LOCK_TIMEOUT_SEC`, default 3600), so only one image build plus stack runs at a time; (2) refuse to start with less than `MIN_HOST_FREE_GB` (20) free on the host or `MIN_DOCKER_FREE_GB` (20) free in the Docker VM; (3) clean up with `down -v --rmi local`, which also deletes the run's three per-project images (≈1.8 GB per run that `down -v` used to leave behind). Never use global prune, volume prune, factory reset or purge; remove abandoned resources by explicit name after checking their compose project label and working directory.

**How each test type stays isolated:**

- **Credentials.** `bun run worktree:env <key>` writes `.env` (mode 600, gitignored) from `.env.example` with freshly generated development-only passwords and secrets (`openssl rand`). It never reads another checkout's `.env`, so no production or main-checkout secret is copied. It refuses to overwrite an existing `.env`/`.env.isolation` and refuses to run in the main checkout. It also writes `.env.isolation` (the e2e and smoke settings) and warns if a port or subnet is already in use.
- **Dev stack and services** (`bun run dev`, `bun run services`) go through `infrastructure/scripts/compose-dev.sh`. In a linked worktree it refuses to run unless `COMPOSE_PROJECT_NAME` is set and is not `magdurlar`, so the volumes are `<project>_pgdata`/`_redisdata`, the networks are `<project>_*`, and the ports and subnet come from the worktree `.env`.
- **Integration tests** use the worktree's own Postgres container and the track's `magdurlar_<track>_test` database (`prepare-test-db.ts` refuses names not ending in `_test`). They use Redis db 15 of the worktree's own Redis. `assertSafeTestTargets` refuses a test target equal to `DATABASE_URL`/`REDIS_URL` or Redis db 0.
- **e2e and smoke** (`bun run test:e2e`, `bun run smoke`) read `.env.isolation` (whitelisted keys only; explicit environment variables win) and create a fresh random project `<prefix>-<hex>` from the production images. Before creating anything, `infrastructure/scripts/lib/isolation.sh` checks:
  - the project name is valid and not `magdurlar`;
  - no compose project, volume, network or container of that name exists;
  - the host port is free;
  - the edge and internal subnets do not overlap any existing Docker network or host route;
  - free disk space (host and Docker VM) and the heavy-run lock (see "Disk and heavy runs").
    Compose runs with shell overrides (`COMPOSE_PROJECT_NAME`, `EDGE_SUBNET`, …) unset, so a developer's shell cannot redirect it. Cleanup (`down -v`) can only reach that run's own project. `E2E_KEEP=1`/`SMOKE_KEEP=1` keep the stack for debugging; remove it afterwards with the `docker compose -p <printed project> down -v` printed by the script's logs.

**One-time setup per worktree** (works in fish, zsh or bash; every command is a plain invocation). Example for track B:

```sh
cd ~/Coding_Stuff/mg-chess
git status --short                          # must be clean before the fast-forward
git merge --ff-only feat/phase2-integration # picks up P0 (CP0); fails safely if the branch diverged
bun install --frozen-lockfile
bun run worktree:env satranc                # writes .env and .env.isolation (fresh dev-only secrets)
bun run services                            # starts only mg-satranc postgres + redis
docker compose ls                           # expect mg-satranc running; magdurlar untouched
```

**Daily commands** (inside the worktree; no environment prefixes needed):

- Unit: `bun test games/satranc packages/shared`; everything: `bun test`.
- Integration: `bun run test:integration`.
- Manual play: `bun run dev`, then open http://localhost:8092 (two browsers or a private window).
- e2e: `bun run test:e2e -- e2e/satranc.e2e.ts`. Smoke (only if you changed something that could affect it; normally integration-only): `bun run smoke`.
- Stop your services: `docker compose -p mg-satranc -f compose.yaml -f compose.dev.yaml down`. Add `-v` **only** to wipe this track's own volumes; never pass another project name.

**Codex track review** (one run plus at most one follow-up; read-only; uses the verified Codex model):

```sh
codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review branch feat/game-chess (git diff feat/phase2-integration...HEAD) according to docs/reviews/satranc.md. Report verified findings with file:line, severity, and a failing scenario."
```

RTK command-output condensing stays as configured globally; do not change global Claude, Codex or OmniRoute settings.

---

## 8. Final integration and security review checklist (CP3, integration agent)

**Build and tests:**

- [ ] lint, typecheck (workspaces + e2e), `bun test`, `bun run test:integration`, `bun run build` plus the leak check, `bun run smoke`, and every e2e spec (platform + 6 games) all pass on `feat/phase2-integration` with INT isolation.
- [ ] `GET /api/games` lists all 8 as `available: true` with `testOnly: false`, and the fixture appears only when `ENABLE_TEST_GAMES` is set.
- [ ] The `production-games.test.ts` catalog parity test passes.

**Isolation:**

- [ ] Every e2e and smoke run used a fresh `<prefix>-<hex>` project with a free port and subnet (preflight output). No stray `mg-*-e2e-*`/`mg-*-smoke-*` projects, volumes or networks remain (`docker compose ls -a`, `docker volume ls`, `docker network ls`).
- [ ] The main `magdurlar` project and its volumes are unchanged.

**Bundle separation:**

- [ ] No `@magdurlar/game-*`, `game-engine` or `database` import in `apps/web` or `packages/shared` (Biome).
- [ ] The Vite guard is active.
- [ ] No marker in `dist`.
- [ ] `apps/web/package.json` depends only on the allowed packages.
- [ ] `grep -r "games/" apps/web/dist` finds no engine sources.

**Hidden information:**

- [ ] Every game's projections were reviewed against its hidden-field list (hands, stock, face-down table cards, racks, captured piles, the indicator draw pool).
- [ ] Non-interference tests exist and pass for Pişti, Okey, 101 and both Batak variants.
- [ ] The frame-level e2e assertions pass: `ownGameMessages` (seat, user id and version per projection) plus per-version private-item comparisons.
- [ ] No `EngineEvent` payload is ever broadcast; the event stays server-side.

**Authority and validation:**

- [ ] Strict action and config schemas (unknown keys rejected).
- [ ] Every action is re-validated server-side, including compound 101 actions and finish groupings.
- [ ] Client hints (`legalMoves`, `legalCards`, `canTakeDiscard`) are only hints.
- [ ] `activeSeats` widening (resign or draw) never lets an out-of-turn `move` through.

**Randomness:**

- [ ] Shuffles, deals, dice, indicators, dealer and colour selection use only `ctx.rng`.
- [ ] No `Math.random`, `Date` or `crypto` in `games/*` (grep).
- [ ] The production registry refuses seeded RNG (existing test).

**Persistence:**

- [ ] State is JSON round-trip stable.
- [ ] For each game, an integration test rehydrates mid-game after a restart.
- [ ] Completion resets the room to `WAITING`, and outcomes include `teamScores` for team modes.

**Session and identity:**

- [ ] Boards send no identity fields.
- [ ] Phase 1 security tests are unchanged and still pass.
- [ ] Rejection messages are Turkish and leak nothing hidden.

**Purity:** `games/*` has no I/O, no imports outside the engine, shared and zod, and no new dependencies in `bun.lock`.

**Accessibility and UX:**

- [ ] Every board can be played by keyboard and has Turkish labels.
- [ ] The turn indicator is a live region.
- [ ] Reduced motion is respected.
- [ ] No inline styles that would violate the CSP (check the browser console during e2e).

**Docs:**

- [ ] Every `docs/games/*.md` has a complete "Variant decisions" section; they are consolidated into DECISIONS **D14** (Okey, 101, Batak and Türk Daması in particular).
- [ ] `ARCHITECTURE.md` (seams, the 8 games, known limitations: no clocks, no spectators UI), `SECURITY.md` (Vite guard, shared-package restriction), `DECISIONS.md` (D13 seams, D14 rule variants), `docs/games/*.md`, `TASKS.md` and `HANDOFF.md` are updated.

**Final review and PR:**

- [ ] The final Codex review runs from `mg-integration` against `docs/REVIEW.md` (Phase 2 scope), with at most 2 follow-up rounds.
- [ ] Push `feat/phase2-integration` and open a PR to `main`. **Do not merge, deploy, or touch production, Cloudflare or DNS.**
