# Review scope

Reviewer: Codex. Read this file, inspect `git diff <base>..<target>` and the surrounding code you need. **Do not modify files.**

## Output format

- Findings only, most severe first. Each finding: **severity** (critical/high/medium/low), **file:line**, a **concrete failure scenario**, and a **minimal fix**.
- Prioritize actionable defects (security, correctness, concurrency, data loss, missing tests) over style.
- Stay under ~700 words unless an important finding needs more. If there are no findings in a category, say so in one line.

## Phase 2 CP1 shared changes (effort: high, targeted)

- Base: `e303d38` Target: `08e1ae0` (branch `feat/phase2-integration`). Focus ONLY on: Docker isolation, cleanup safety, heavy-test locking, production rate limits, completed-game state handling.
- Paths: `infrastructure/scripts/{e2e.sh,smoke.sh,worktree-env.sh,compose-dev.sh}`, `infrastructure/scripts/lib/*`, `compose*.yaml`, `apps/api/src/{env.ts,app.ts,auth/routes.ts}`, `apps/web/src/lib/game-session.ts`, `apps/web/src/pages/room.tsx`, related tests.
- Only report critical/high defects with a concrete failure scenario (e.g. cleanup removing another stack's resources, lock not released or bypassable, production able to raise the register limit, finished-game state leaking or acting on a stale session). Skip style and medium/low items.
- Do not modify files.

## Phase 2 CP3 final integration review (effort: high, targeted)

- Base: `4fb77de` (main) Target: HEAD of `feat/phase2-integration` (all eight games plus CP1 shared fixes c6afe5f and the Batak merge). Do not re-review each track; each already passed its own Codex review (see `docs/reviews/*.md`).
- Focus on cross-game integration defects and unresolved risks: auth and session authorization; room membership and seat isolation; hidden cards/tiles in every game (Pişti, Okey, 101, both Batak, Tavla/Dama/Satranç have none); state transitions, concurrency and duplicate actions; completion, scoring, rematch; reconnection and restart recovery; production registry (`apps/api/src/games/production-games.ts`, `env.ts`, fixture exclusion) and frontend routing (`apps/web/src/games/{boards,options}.ts`); server-only code separation; Docker isolation, destructive cleanup safety, heavy-run lock (`infrastructure/scripts`, `compose*.yaml`); production config and deployment readiness (`.env.example`, `compose.yaml`, nginx).
- Include the final Batak fixes (`games/batak`, `apps/web/src/games/batak`) only for cross-game interaction.
- Report only critical/high/medium defects with a concrete failure scenario and minimal fix, verified against code. Do not modify files.

## Phase 2 CP3 follow-up (effort: high, targeted)

- Diff: `git diff 106a400^ 106a400` ONLY (the six CP3 fixes). Do not review anything else.
- Check each fix for correctness, regressions and bypasses: compose-dev.sh `-p` pinning; heavy-lock `lock_age_sec` reaping (macOS and Linux stat); `COMPOSE_ISOLATION_UNSET` (does unsetting any key break e2e/smoke env-file interpolation?); realtime `close()` without disconnectSockets; `broadcast` delivery retry (duplicates, ordering, blocking the action path); `seatCounts` / `capacityAllowed` (create, updateSettings, UI).
- Report only critical/high defects with a concrete failure scenario and minimal fix. Do not modify files.

## Phase 4 UI-4P0 (effort: high, targeted)

- Base: `410bbdd` Target: working tree at the UI-4P0 head of `feat/phase4-ui-1b` (commits `6e50ac8` room metadata, `4892d34` UI-3 refinements, `14c962b` gameplay foundations, then docs and worktree preparation). Context: `docs/phase4/ROOM-CONTRACT.md`, `docs/phase4/TRACKS.md`, `docs/phase4/PLAN.md`.
- Focus ONLY on: (1) the public room metadata contract: `teams` and `turnOrder` on `RoomSnapshot` (`packages/shared/src/room.ts`, `GameLauncher.teamPlan` in `apps/api/src/games/{launcher,game-service}.ts`, `snapshot()` in `apps/api/src/lobby/room-service.ts`, `apps/api/test/room-teams.int.test.ts`); (2) the shared gameplay foundations in `apps/web/src/components/game/*`, `apps/web/src/lib/game-ui.ts`, the `play-target` utility and sizing variables in `apps/web/src/styles.css`, and their use in `apps/web/src/pages/room.tsx` and `apps/web/src/components/room/waiting-table.tsx`.
- Questions to answer with evidence: Can `teams`/`turnOrder` leak anything beyond seat numbers (config values, hands, tiles, seeds, hidden state), or be seen by a non-member? Does `teamPlan` ever disagree with the teams the game assigns at start (Eşli Batak, Pişti partners with 4 players, 101 Okey pairs; seat gaps; capacity changes; configs that fail to parse; games without `assignTeams`)? Can it throw or block `snapshot()` (it runs inside transactions)? Do the web components trust or derive anything from client-sent identity, infer teams or turn from positions, regress accessibility (aria-current, disclosure semantics, progressbar values), or break test ids the e2e suite reads (`seat` attributes, `room-code`, `game-result`, `turn-indicator`)?
- Report only critical/high defects with a concrete failure scenario and minimal fix, verified against code. Skip style, medium and low items. Do not modify files.

## Phase 4 UI-4 integration (effort: high, targeted)

- Base: `359eca1` (UI-4P0 head) Target: HEAD of `feat/phase4-ui-1b`. The diff is the three track merges (`78f6a67` cards, `4a10732` boards, `784285a` tiles) plus the integration commits after them (`git log 784285a..HEAD`): live seat presence through `PresenceProvider`, the unified result/readiness/rematch block (`GameResult`), safe-area and dialog fixes, the compact Okey/101 and card-table layouts, the Tavla landscape layout, and the real 101 Okey E2E (`e2e/okey101.e2e.ts`, `e2e/okey101-bot.ts`).
- Focus ONLY on: (1) shared contracts — `BoardProps`, `PresenceProvider`/`usePresence`, `GameResult` and its use in `apps/web/src/pages/room.tsx` (owner permissions, server-authoritative readiness, `winnerSeats` ranking for penalty games and team games, rematch controls placement); (2) accessibility — names and roles kept, `aria-current`, live regions, keyboard operation of the rack and the two-step card confirm, target sizes, nothing conveyed by colour alone, truncated names still reachable; (3) hidden state — no board prop, data attribute, aria-label or test hook may carry another seat's cards or tiles (face-down rows expose only a count); (4) input handling — duplicate or accidental plays (overlapping cards, double clicks while `pending`, select-then-confirm on touch), actions sent while offline; (5) regressions in the E2E specs (the `bg-danger/20` class assertion in `e2e/dama.e2e.ts` became data attributes) and in `apps/web` must not import `@magdurlar/game-engine` or `games/*`.
- No engine, API or scoring changes were made in this phase; report if you find one. Report only critical/high defects with a concrete failure scenario and minimal fix, verified against code. Do not modify files.

## Phase 4 UI-5 gameplay feel, motion, audio and interaction (effort: high, targeted)

- Base: `4142c4d` (UI-4 integration head) Target: HEAD of `feat/phase4-ui-1b` (`git log 4142c4d..HEAD`). Web-only change: no engine, API, scoring or migration changes (report if you find one).
- Design: `apps/web/src/lib/game-events.ts` derives presentation events (public facts only: seats, squares, counts) from a _clean_ transition (same `gameSessionId`, `version === prev + 1`); `components/game/feedback.tsx` (`FeedbackProvider`, `useFx*`, `PieceEffects`) turns them into CSS/WAAPI effects and sounds; `lib/audio.ts` is a lazy Web Audio synth (no files); `lib/prefs.ts` holds local preferences (`mg.prefs.v1`); `lib/use-flip.ts` has the FLIP and slide helpers.
- Focus ONLY on: (1) race conditions and duplicate actions — can an effect, a timer or a pending animation delay, block or double-submit a move; do effects ever read or alter authoritative state; (2) stale event replay — first snapshot, reconnect, version gap, duplicate, session change, rematch, StrictMode double-invoke; (3) hidden information — events, data attributes, aria-labels, effect keys and the rack diff must not expose another seat's cards or tiles; the dice effect must only show server values; (4) accessibility — reduced-motion (`prefers-reduced-motion` and the `data-motion` preference), nothing conveyed by sound or motion alone, the phone meld disclosure (`aria-expanded`, forced-open rule, keyboard), live regions not spammed; (5) audio lifecycle and cleanup — AudioContext creation after a gesture only, suspended/closed contexts, `dispose()`, timers cleared on unmount, node cleanup, overlap limits; (6) mobile performance — layout thrash in the FLIP/slide layout effects, per-render work, long animations.
- Report only critical/high defects with a concrete failure scenario and minimal fix, verified against code. Skip style, medium and low items. Do not modify files.

## Phase 4 UI-6 release review (effort: high, whole phase)

> **Base correction (verified with `git merge-base --is-ancestor`):** `main` is `4fb77de` (platform foundation). `87114e6` ("integrate eight production multiplayer games", the Phase 2 merge) is a descendant of `main` and is the true base of Phase 4 (52 commits to HEAD `7225e63`). This review used `4fb77de`, so it covered **Phase 2 plus Phase 4** (a superset of the Phase 4 diff), not Phase 4 alone; Phase 2 had already passed its own reviews (`docs/reviews/cp*.md`), and the review's focus list was Phase 4 UI code. The intended Phase 4 base for the final review below is `87114e6`.

- Base: `4fb77de` (main) Target: HEAD of `feat/phase4-ui-1b` (`git diff 4fb77de..HEAD`; ignore `docs/**` screenshots and lockfiles). This is the complete Phase 4 UI/UX overhaul; earlier checkpoint reviews are in `docs/reviews/` (ui4p0, ui4int, ui5) and their findings are already fixed. Web-only: no engine, API, scoring or migration change is intended apart from the room metadata contract (`teams`, `turnOrder`) in UI-4P0 (report any other).
- Focus: (1) correctness regressions in the room page, lobby, dialogs, game boards and result/rematch flow; (2) security and hidden information: nothing in props, data attributes, aria-labels, effect keys, events or logs may carry another seat's cards or tiles; identity only from the server session; no dev-only route, fixture game or harness in the production bundle (`apps/web/src/main.tsx`, `import.meta.env.DEV`); (3) multiplayer synchronization: version ordering (`newerGame`), sync replies, stale selections, duplicate submissions while `pending`, rematch/new session, reconnect; (4) room metadata and presence (`PresenceProvider`, `teams`, `turnOrder`); (5) result ranking (penalty games rank lowest-first, team games must not rank individuals); (6) accessibility: dialogs (`components/ui/dialog.tsx`), live regions, reduced motion, labels, targets; (7) mobile interactions (two-step card confirm, rack, phone meld disclosure); (8) motion/audio lifecycle (`lib/audio.ts`, `lib/prefs.ts`, `components/game/feedback.tsx`, `lib/use-flip.ts`): leaks, timers, listeners, autoplay; (9) production build and configuration (`infrastructure/`, `compose*.yaml`, `apps/web/vite.config.ts`, `docs/DEPLOYMENT.md`).
- Report only critical/high (and medium only if cheap to fix) defects with a concrete failure scenario and minimal fix, verified against code. Do not modify files.

## Phase 4 UI-6 follow-up (effort: high, targeted)

- Diff: `git diff 090c8b9^ 090c8b9` ONLY (fixes for the five medium findings of the release review). Do not review anything else.
- Check each for correctness, regressions and bypasses: (1) `applyPush` in `apps/web/src/lib/game-session.ts` and its use in `room.tsx` (a push as first projection is dropped while the room names no session; the finished table after a game must still show, a game start where `game:state` beats `room:state` must still reach the board through `game:sync`); (2) the chess promotion dialog now uses the shared native `Dialog` (`satranc/board.tsx`): focus trap, Escape, focus return, pending state, the `promotion-dialog` / `promote-*` test ids; (3) `feedback.tsx` sync handling clearing the batch; (4) `game-result.tsx` team totals for team games (`outcome.teamScores`; 101 Okey penalties: lowest wins); (5) the lazy fixture table (`room.tsx`, `lib/fixture-view.ts`).
- Report only critical/high defects with a concrete failure scenario and minimal fix. Do not modify files.

## Phase 4 final release review (effort: high, release blockers only)

- Base: `87114e6` (verified ancestor of HEAD; the Phase 4 base) Target: HEAD of `feat/phase4-ui-1b` (`git diff 87114e6..HEAD`; ignore `docs/**` and lockfiles). Earlier checkpoint and UI-6 findings are already fixed (`docs/reviews/*.md`); do not repeat them.
- Focus ONLY on release blockers (critical/high): (1) authentication and authorization regressions; (2) hidden game-state leaks to the wrong seat or a spectator (web props, DOM attributes, events, logs); (3) multiplayer synchronization and reconnect (version gaps, stale or cross-session projections, sync replies); (4) game action correctness (the UI must send only the actions the server projection allows, and never client-sent identity); (5) production exposure of the test fixture game or dev routes (`ENABLE_TEST_GAMES`, `/tasarim`, the lazy `fixture-table` chunk); (6) deployment and rollback correctness in `docs/DEPLOYMENT.md` and `docs/phase4/RELEASE.md` (compose, env, migrations: Phase 4 claims none).
- No cosmetic, naming or refactoring suggestions. Report each finding with file:line, a concrete failure scenario and a minimal fix. Do not modify files.

## Phase 5A Tavla transactional turns (effort: high, correctness)

- Base: `d13b1ad` (production) Target: HEAD of `feat/phase5-gameplay-ux` (`git diff d13b1ad..HEAD`; ignore screenshots). Design: `docs/phase5/PLAN.md`.
- Focus: (1) turn legality under undo/reset/confirm (maximum dice, higher die, doubles, bar entry, bear-off, final checker, match scoring); any path that finalizes, skips or rewinds a turn wrongly; (2) trust and concurrency: versions, duplicate ids, stale actions, resign/abort with a draft, multiple tabs, restart; (3) persisted-state compatibility: games in progress at deploy time, stale drafts, the rollback script `apps/api/src/games/tavla-confirm-pending.ts` and its runbook; (4) web: status messages, controls, silent undo (`lib/game-events.ts`, `components/game/feedback.tsx`), exactly-once turn cues, accidental irreversible input, accessibility and phone layouts.
- Report critical/high/medium defects with a concrete failure scenario and minimal fix, verified against code. Do not modify files.

## Phase 5C + 5D registration and disconnect cleanup (effort: high, correctness)

- Diff: `git diff 49df2d3..HEAD` (ignore screenshots). Design: `docs/phase5/PLAN-5CD.md`.
- Focus: (1) registration: anything that weakens auth, rate limits or uniqueness, or breaks existing accounts or startup with an old `.env`; (2) 300 s grace: wrong expiry or early closure, races between reconnect, cleanup, joins, game actions and multiple sockets, restart behaviour, stale memberships, lost notifications or lobby updates, an aborted game recording a result; (3) web: countdown correctness, stale notices, wrong closure message, behaviour against an older API; (4) deployment and rollback notes.
- Report critical/high/medium defects with a concrete failure scenario and minimal fix, verified against code. Do not modify files.

## Phase 5B gameplay UX, plus the unreviewed 5C/5D fixes (effort: high, correctness and security)

- Part 1 (main): `git diff b2b8407..HEAD -- apps/web e2e`. Intent: `docs/phase5/PLAN-5B.md`, DECISIONS D18. Web only; no protocol or server change.
- Part 2: `git show 76819c0` (fixes to the previous review, never re-reviewed: idle backstop, `room:closure`, lobby `room:closed`, snapshot ordering, isolation env). The accepted design: cleanup may lag the grace deadline by one sweep and a reconnect in that window keeps the seat (not a finding).
- Focus: (1) an unsent move, bid or arrangement that is sent without confirmation, sent twice, sent stale, or survives a version, session or connection change; (2) undo that can reverse or appear to reverse a committed action, or resurrect a departed tile; (3) hidden information in status text, live regions or events; (4) wrong or misleading instructions versus the authoritative phase and legal actions; (5) replayed notifications after reconnect, duplicate announcements, keyboard focus loss, hook-order or render-loop bugs; (6) `room:closure` authorization.
- Report critical/high/medium defects with a concrete failure scenario and minimal fix, verified against code. Do not modify files.

## Phase 5E final release review (effort: high, correctness, security, release safety)

- Diff: the complete Phase 5, `git diff d13b1ad..HEAD -- . ':!*.png'` (base = origin/main = production).
- Priorities: (1) Tavla draft turns: undo, reset, confirm, mandatory legal moves, dice consumption; (2) compatibility of persisted state: a game saved by the base revision (also mid-turn) under HEAD, and a HEAD draft under the base after `apps/api/src/games/tavla-confirm-pending.ts`; (3) reconnect, restart and timeout races; multi-tab presence; room closure and stale memberships; (4) open registration security and rate limits, including an unchanged old `.env`; (5) Okey undo and hidden information; (6) pending-action locking and duplicate submissions; (7) the fixes listed in `docs/reviews/phase5b.md` (2ff5f99) and `docs/reviews/phase5cd.md` (76819c0), neither re-reviewed; (8) deployment and rollback notes in `docs/DEPLOYMENT.md`.
- Accepted design, not findings: cleanup may lag the grace deadline by one sweep and a reconnect in that window keeps the seat; the Okey arrangement survives other players' turns.
- Report only release-blocking or meaningful correctness/security defects with a concrete failure scenario and minimal fix, verified against code. Say plainly if there are none. Do not modify files.

## Phase 5E follow-up (effort: high)

- Diff: `git diff 0c4918c..HEAD -- apps e2e` (fixes for the Phase 5E findings, plus a Firefox focus fix).
- Check that each fix closes its finding without a new defect: room.tsx closure-after-notice handling; Okey arrangement reset after a connection gap (render-time state updates); Tavla reset on connection change and the focus condition.
- Report only meaningful defects with a concrete scenario, or say there are none. Do not modify files.
