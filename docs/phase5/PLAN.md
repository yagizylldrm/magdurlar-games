# Phase 5A: Tavla transactional turns (plan)

Base: d13b1ad (production). Branch: feat/phase5-gameplay-ux. No DB migration, no new socket events, no change to the action envelope, to GameRuntime or to GameService.

## 1. Decision

**Chosen: (a) committed turn start plus a validated draft of provisional moves, with the working position kept in the existing fields.**

- At each roll the engine stores a draft: the committed position and dice at turn start, plus the list of provisional steps (each with its hit flag). The existing fields (points, bar, off, dice) keep holding the _working_ position (start with the draft replayed). Each move, undo, reset and confirm is an ordinary versioned action: persisted atomically, deduplicated by actionId and checked against expectedVersion like every other action today.
- Undo pops the last step and rebuilds the working position by replaying start + remaining steps. Reset clears the steps and restores start. Neither uses the rng, and both restore positions, hit checkers, bar, borne-off counts and dice exactly.
- Why the working fields stay materialized: view(), legalSteps() and the web board keep working unchanged, and a partial turn is still a valid state for the previous release (see section 5).

**Rejected: (b) a persisted undo stack** (a full snapshot pushed before each step). It repeats what start + steps already determine, gives two sources of truth that must agree with the working fields, makes rows bigger, and adds nothing: a turn has at most 4 steps, so replay is cheap and obviously exact.
**Also rejected: a client-side draft submitted as one playTurn(steps[]).** The browser would need the rules engine to show legal targets (apps/web must not import it), a refresh or a second tab would lose the draft, and the opponent would see nothing until the submit.

**What the opponent and spectators see:** the live working position, marked as unconfirmed. Tavla has no hidden information (SECURITY.md CP3), and this matches over-the-board play, where you watch the opponent move checkers and pick them up again. It keeps one projection that is the same for every viewer except seat and legalSteps (assertSamePublicViews still holds), and the board does not jump when the turn is confirmed. The cost is that viewers see the mover's undo churn, which is acceptable because undo makes no sound or effect (section 6).

## 2. State, action, view and event changes

packages/shared/src/games/tavla.ts:

```ts
export type TavlaAction = ... | { type: "undo" } | { type: "reset" } | { type: "confirm" };
export interface TavlaPlayedStep extends TavlaStep { hit: boolean }
export interface TavlaDraftView {
  moves: TavlaPlayedStep[];   // provisional steps this turn, oldest first
  playable: number;           // dice still playable now (maxDiceUsable); 0 when complete
  canConfirm: boolean;        // legalSteps(working, turn, dice) is empty
}
// TavlaView gains: draft?: TavlaDraftView | null  (optional: an older API omits it; null outside phase "move")
```
isTavlaView must NOT require draft. dice keeps meaning "remaining dice". The web derives the original dice from lastRoll.dice (doubles expand to 4) and marks the used ones as original minus remaining (a multiset difference), which also works for legacy mid-turn states.

games/tavla/src/index.ts (server-only):

```ts
interface TavlaDraft { seat: number; start: Position & { dice: number[] }; moves: TavlaPlayedStep[] }
interface TavlaState { ...existing; draft?: TavlaDraft | null }   // optional: absent in pre-5A rows
```
Action schema: add z.strictObject({type: z.literal("undo"|"reset"|"confirm")}) (three strict members).

Engine events (server history only): moved {seat, from, to, die, hit, provisional: true}; move_undone {seat, step}; turn_reset {seat, undone: n}; turn_confirmed {seat, moves, unusedDice}; turn_passed (unchanged, automatic pass only); game_won and match_won are now emitted only by confirm.

## 3. Rules and legality for partial turns (games/tavla)

rules.ts: add replay(start, seat, moves) -> {points, bar, off, dice} (clone start, then for each step applyStep and remove its die), and samePosition(a, b) (compares points, bar, off and dice in order).

index.ts helpers:

- currentDraft(state): returns null unless phase === "move". Returns state.draft when it is _consistent_: draft.seat === state.turn and samePosition(replay(draft), state). Otherwise it derives {seat: turn, start: snapshot(state), moves: []}. This one check covers legacy rows (no draft key) and drafts left stale by a rollback (section 5).
- roll: as today; if legal steps exist, set state.draft = {seat, start: snapshot, moves: []}. If there is no legal _initial_ step, pass automatically as today (lastRoll.blocked = true, turn_passed, endTurn).
- move: validate exactly as today (validateMove against the working position and remaining dice; the max-dice, higher-die, bar-first and bear-off rules all come from legalSteps). apply: d = currentDraft; applyStep; remove the die; push {...step, hit}; state.draft = d. **Do not call continueTurn or finishGame after a move.** Bearing off the 15th checker leaves phase "move" and outcome() null.
- undo: allowed only in phase "move", for seat === turn (else NOT_YOUR_TURN), with currentDraft.moves non-empty (else ILLEGAL_ACTION "Geri alınacak hamle yok."). apply: pop, then write replay() into the working fields.
- reset: same checks as undo; apply: moves = [], restore start.
- confirm: phase "move", seat === turn, and legalSteps(working, seat, dice).length === 0; else ILLEGAL_ACTION "Önce zorunlu hamlelerin tamamını oynamalısınız." apply: if off[seat] === 15, finishGame (mars uses the loser's off at confirm time); otherwise emit turn_confirmed and endTurn. Either way draft = null.
- Why "no legal step left" means "all mandatory moves done": every accepted step starts a sequence that uses the maximum number of dice from its position, with the higher-die rule applied when only one die can be used. So a prefix that cannot be extended has used the maximum. Undo keeps this true because every prefix of an accepted sequence was itself accepted. legalSteps is recomputed from the working position for every view, so it is fresh after each move and each undo.
- draft = null in endTurn, finishGame, resetBoard (next game) and resign. Resign with a draft: restore draft.start first (unconfirmed moves never count), then concede the match as today.
- view(): draft = phase "move" ? {moves, playable: maxDiceUsable(working, turn, dice), canConfirm} : null, identical for every viewer. legalSteps is still sent only to the mover.
- validate() must stay pure: currentDraft never mutates state.

## 4. Lifecycle interactions

- Turns, games and sessions: the draft lives inside one turn of one GameSession. Every action names gameSessionId, and expectedVersion must equal the current version, so a delayed undo cannot land after a confirm, in the next game or in a rematch.
- Resign (either seat, any time): see above. Abort or idle close (room-service abortActive): the status becomes ABORTED and the state is kept as is. The finished board shows the working position with its moves listed under "Onaylanmamış hamleler", and no controls.
- There are no turn timers (platform-wide), so a pending turn never times out. Each draft action updates room.lastActivityAt through commit.
- Match scoring is computed only at confirm. A rematch is a new session with a fresh state. The next game in a match starts from gameOver, where resetBoard clears the draft.
- Refresh, reconnect, multiple tabs and restart: the draft is part of the persisted state, so game:sync and the rehydrated runtime return it. Tabs of the same user get the same pushes. A duplicate actionId gives DUPLICATE_ACTION and a stale version gives STALE_VERSION (the client then re-syncs), both enforced by the existing runtime.

## 5. Legacy state and rollback

- **Games in progress at deploy time** have no draft key. They need no migration: currentDraft derives a draft whose start is the current position, so steps played before the deploy stay committed and steps after it can be undone. No auto-pass after a move is needed for them: under the old rules a mid-turn row always has a legal step.
- **Rolling back to the previous release with new-shape rows:** the old code ignores draft. A partial turn (dice left, legal step available) is a valid old state. The old release cannot advance only one kind of state: "complete but not confirmed" (canConfirm, including the final checker borne off). Add apps/api/scripts/tavla-confirm-pending.ts (package script tavla:confirm-pending, shipped with the API image because the Dockerfile copies all of apps/api). For each ACTIVE tavla session whose state accepts confirm, it applies {type:"confirm"} through the definition with an rng that throws if called. In one transaction it locks the room (lockRoomById), runs updateMany where {id, version, status: ACTIVE}, writes version + 1, inserts game_event {type: "system_confirm", actorUserId: null, actionId: null, payload: {seat, events}}, and calls finishRoomGame when there is an outcome. Incomplete drafts are left alone. Runbook (DEPLOYMENT.md): stop the new API, run the script, then start the old API and web together.
- **Rolling forward again:** a draft left stale by old-release moves fails the replay check and is ignored.
- **Mixed versions:** a new web with an old API sees no draft, so it shows no undo or confirm controls and uses the old status rules. An old cached web with the new API cannot confirm a complete turn; release notes say to reload open tabs.

## 6. Web

apps/web/src/games/tavla/status.ts (new, pure): tavlaStatus(view, me, live, nameOf) -> string, tavlaControls(view, me, live, pending) -> {roll, undo, reset, confirm}, and diceDisplay(view) -> {value, used}[].

| #   | State (view as seen by me)                             | Status (tavla-status)                             | Enabled                                       |
| --- | ------------------------------------------------------ | ------------------------------------------------- | --------------------------------------------- |
| 1   | opening, my die not rolled or a tie                    | Başlangıç zarını at                               | Zar at                                        |
| 2   | opening, waiting for the opponent                      | Rakibin başlangıç zarı bekleniyor                 | none                                          |
| 3   | roll, turn = me                                        | Sıra sende — Zar at                               | Zar at                                        |
| 4   | roll, turn = opponent, lastRoll.seat = me, blocked     | Oynanabilir hamle yok — Sıra geçti                | none                                          |
| 5   | roll, turn = opponent, lastRoll.seat = me, not blocked | Tur tamamlandı — Rakibin sırası                   | none                                          |
| 6   | roll, turn = opponent, otherwise                       | Rakibin zar atması bekleniyor                     | none                                          |
| 7   | move, turn = me, !canConfirm                           | Sıra sende — {playable} zar hakkın kaldı          | Geri al, Baştan al (if moves > 0)             |
| 8   | move, turn = me, canConfirm                            | Hamlelerin tamamlandı — Turunu bitir              | Turu bitir; Geri al, Baştan al (if moves > 0) |
| 9   | move, turn = opponent                                  | Rakip oynuyor — hamleler onaylanmadı              | none                                          |
| 10  | gameOver                                               | Oyun bitti — Yeni oyun için zar at                | Zar at                                        |
| 11  | matchOver or status != ACTIVE                          | Maç bitti / Oyun bitti                            | none                                          |
| 12  | spectator (seat null)                                  | Sıra: {name} — zar atacak / oynuyor (onaylanmadı) | none                                          |
| -   | draft missing (old API), move, me                      | Sıra sende — {dice.length} zar hakkın kaldı       | none of the new controls                      |

While pending is true (an action in flight or the socket not live), every button is disabled and the status text does not change.

board.tsx:

- One status region, always mounted: p role="status" aria-live="polite" aria-atomic="true" data-testid="tavla-status". Remove aria-live from the dice row. Give TurnIndicator an announce?: boolean prop (default true) and pass false, so the "Sıra sende" chip and its testid stay but are not announced twice.
- Dice row: diceDisplay shows the original dice. Used ones use the existing Die used style plus data-used="true", aria-label "Zar: N, kullanıldı", and sr-only "Kalan zarlar" stays. Show it for both players and spectators during "move".
- Controls row (same row, primary action on the right): in phase "move", "Turu bitir" (primary, data-testid tavla-confirm) takes the Zar at slot. "Geri al" (ghost, Undo2 icon, tavla-undo) and "Baştan al" (ghost, RotateCcw icon, tavla-reset) are rendered for the mover and disabled per the table. Existing Button primitive with min-h-11 targets. flex-wrap keeps the row inside the viewport at 360px portrait and in the short-land right column (17rem).
- Turn moves: ol data-testid="tavla-turn-moves" titled "Bu turdaki hamleler" (or "Rakibin onaylanmamış hamleleri" for viewers), items like "13 → 7 (6)" with "· vurdu" when the step hit. Reuse stepLabel for aria text.
- Focus: when canConfirm becomes true and focus was in the step list or on body, move focus to Turu bitir. After an undo, keep focus on Geri al.
- Keep the Midnight palette, Roboto Slab, board artwork and the existing classes.

game-events.ts tavla(): first, return no events when p.phase === "move", n.phase === "move", n.turn === p.turn and the length of n.draft.moves is smaller than p.draft.moves (undo or reset). This blocks the false "hit" that undoing a bar entry would cause (the mover's bar sum grows), the move pulse and any sound. A confirm changes only turn, so it gives exactly one turn event (the chime for the opponent). The end and win effects come only from the confirm that finishes the game. The dice event still keys on lastRoll changes, which undo never touches. A sync reply still only resets the baseline (feedback.tsx is unchanged).

## 7. File-by-file

1. packages/shared/src/games/tavla.ts: the types in section 2.
2. games/tavla/src/rules.ts: replay, samePosition.
3. games/tavla/src/index.ts: schema, TavlaDraft, currentDraft, validate/apply for move, undo, reset, confirm and resign, view.draft, and removing continueTurn after moves (keep it only for the auto-pass at roll).
4. games/tavla/test/tavla.test.ts: update the tests that relied on auto end-turn (doubles, "turn passes when the remaining die cannot be played", scoring) and add the engine tests in section 8.
5. apps/api/scripts/tavla-confirm-pending.ts (new; exports confirmPendingTavlaTurns(prisma, registry) plus a CLI main) and apps/api/package.json script.
6. apps/api/test/games/tavla.int.test.ts: nextAction sends confirm when view.draft.canConfirm. New tests in section 8. New apps/api/test/games/tavla-confirm-pending.int.test.ts.
7. apps/web/src/games/tavla/status.ts (new), board.tsx; apps/web/src/games/common/turn-indicator.tsx (announce prop).
8. apps/web/src/lib/game-events.ts: undo guard.
9. apps/web/test/games/tavla/status.test.ts (new); apps/web/test/feedback.test.ts: tavla undo, reset and confirm cases.
10. e2e/tavla.e2e.ts (update the flow to confirm, plus new tests); e2e/responsive.e2e.ts (mid-turn controls in the viewport); e2e/a11y.e2e.ts (axe scan mid-turn).
11. Docs: docs/games/tavla.md (rules, actions and view; variant decisions 5 and 6 rewritten), docs/DECISIONS.md D15 (transactional turns: a vs b, visible drafts), docs/DEPLOYMENT.md (rollback runbook step), docs/SECURITY.md (one line: undo restores only the server-held turn start; clients never send board state), docs/TASKS.md, docs/HANDOFF.md.

## 8. Tests

Engine (bun test, crafted positions plus an rng that throws on undo, reset and confirm):

- A single undo restores points, bar, off and dice. Several undos in a row. Reset. Undo or reset with no moves is rejected.
- Undo of a hit puts the opponent's blot back on its point. Undo of a bar entry puts the checker back on the bar and forces bar-first again. Undo of a bear-off.
- Doubles: 4 steps; undo 2 and play a different line.
- Max-dice and higher-die: after undo, legalSteps equals the value at the roll, and a step that strands a die is still refused.
- A blocked roll auto-passes. A partial block (the remaining die cannot be played after a move) gives no auto-pass: phase stays "move" and confirm is allowed.
- No auto-finalize after the last die. An early confirm is rejected. Undo after a confirm is rejected (NOT_YOUR_TURN, and ILLEGAL_ACTION when the same seat must roll again after an opponent's auto-pass).
- Final checker: off is 15 while phase is "move" and outcome is null; undo works; confirm gives gameOver or matchOver with correct mars and points.
- Resign with a draft restores the start, then concedes. The next game and endTurn clear the draft. view.draft is null outside "move" and identical for both seats and spectators.
- Legacy row without a draft key: move and undo work, the pre-deploy position cannot be undone. A stale draft (seat mismatch or replay mismatch) is ignored.
- Strict schema for undo, reset and confirm (extra keys are rejected).

Integration (Postgres and Redis, SeededRng plus crafted states written through ctx.prisma):

- Move, undo and reset over sockets: the version goes up by one each time, both seats get identical public views including the draft, and legalSteps go only to the mover.
- An opponent's undo or confirm gives NOT_YOUR_TURN. An early confirm gives ILLEGAL_ACTION. A duplicate undo actionId gives DUPLICATE_ACTION. A stale expectedVersion gives STALE_VERSION. Every rejection leaves the version unchanged.
- Final checker: the session stays ACTIVE and the room stays IN_GAME until confirm; then the session is COMPLETED, outcome reason "match", and the room is finished.
- Restart mid-turn: sync returns the same draft, and undo after the restart restores the pre-restart start. A second socket of the same user (multi-tab) gets the same pushes.
- A legacy-shape row (draft key deleted) mid-turn: sync, move and undo work.
- confirm-pending script: a complete draft goes to version + 1 (turn passed, or game completed and room finished); an incomplete draft is untouched.

Web unit: every row of the status table, including the legacy no-draft view. game-events: undo and reset give [], undoing a bar entry gives no "hit", and a confirm gives exactly one turn event.

Playwright, two browsers:

- The mover moves; the watcher sees the same rendered points and "Rakip oynuyor — hamleler onaylanmadı".
- Geri al restores both boards. Two moves then Baştan al restores the start.
- Turu bitir is disabled until the turn is complete; after it, the mover reads "Tur tamamlandı — Rakibin sırası" and the watcher reads "Sıra sende — Zar at".
- Reload in the middle of the turn keeps the draft and the controls.
- Used dice are marked. Exactly one tavla-status region.
- Responsive: the controls are visible without scrolling at 390×844 and 844×390.
- Frame-level check: legalSteps only reach the mover.

## 9. Risks

- Skipping the rollback script leaves complete unconfirmed turns stuck under the old release (only resign works). Mitigation: the runbook step and a test of the script.
- An old cached web tab cannot confirm a complete turn; mitigated by the reload note in the release notes.
- Viewers see the mover's undo churn; it is silent and labelled.
- Undo spam is limited by the per-user token bucket. History rows grow by about 2 per turn (negligible).
- e2e dice are random: doubles, blocks and bear-off are covered in engine and integration tests with seeded or crafted states, not in e2e.
- A view computes legalSteps and maxDiceUsable for each projection. Both are bounded depth-first searches over at most 4 dice, so the cost is negligible.
