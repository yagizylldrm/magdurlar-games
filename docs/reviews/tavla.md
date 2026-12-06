# Review brief — Phase 2 track C: Tavla

Branch `feat/game-backgammon`, scope `git diff feat/phase2-integration...HEAD`.

## Scope

- `games/tavla/src/{index,rules}.ts`: rules engine (pure).
- `games/tavla/test/tavla.test.ts`: unit tests, including bounded seeded playouts.
- `packages/shared/src/games/tavla.ts`: browser-safe view, action and config input types plus helpers.
- `apps/web/src/games/tavla/{board,options}.tsx`: board and room options.
- `apps/api/test/games/tavla.int.test.ts`: API integration tests.
- `e2e/tavla.e2e.ts`: browser test.
- `docs/games/tavla.md`, this file.

## Rules implemented

See `docs/games/tavla.md`: standard position, single-die opening (ties re-roll), roll then move steps, doubles ×4,
bar entry first, blocked points, hits, bearing off (exact or higher from the highest point, only when all home),
maximum-dice and higher-die rules via depth-first search, automatic pass, Mars = 2, match to 1/3/5/7, resignation
concedes the match.

## Variant decisions

Listed in `docs/games/tavla.md#varyant-kararları--variant-decisions` (10 entries): single-die opening; no cube; Mars 2 /
no triple; maximum-dice and higher-die rules; automatic pass; no undo; resignation concedes the match; next game
starts on a roll; tie stays visible; smallest die for bear-off clicks in the UI.

## Focus areas

1. **Rule correctness**: `legalSteps`/`maxDiceUsable` in `games/tavla/src/rules.ts` (maximum dice, higher-die rule
   only when exactly two different dice and max = 1, bear-off from the highest point, bar entry, hits). Turn
   transitions in `continueTurn`/`endTurn`, game and match end in `finishGame`.
2. **Validation completeness**: strict schemas; every `move` checked against the server-computed legal set;
   `activeSeats` returns both seats (for resign) so `validate` must refuse out-of-turn `roll`/`move`.
3. **Hidden information**: none in Tavla; check that views carry no state beyond the public board, and
   `legalSteps` goes only to the moving seat.
4. **Purity**: no `Date`, `Math.random`, `crypto` or I/O in `games/tavla`; dice only from `rng`.
5. **Bundle separation**: `apps/web` imports only `@magdurlar/shared/games/tavla`.
6. **Board**: Turkish `aria-label`s, keyboard play (buttons only), no inline styles, `motion-safe:`.
7. **Test gaps**: anything in the acceptance list not covered.

## Diffstat

```
apps/api/test/games/tavla.int.test.ts | 215 +++++++++++++
 apps/web/src/games/tavla/board.tsx    | 368 +++++++++++++++++++++-
 apps/web/src/games/tavla/options.tsx  |  39 ++-
 e2e/tavla.e2e.ts                      | 160 ++++++++++
 games/tavla/src/index.ts              | 319 ++++++++++++++++++-
 games/tavla/src/rules.ts              | 168 ++++++++++
 games/tavla/test/tavla.test.ts        | 564 ++++++++++++++++++++++++++++++++++
 packages/shared/src/games/tavla.ts    | 118 +++++++
 8 files changed, 1941 insertions(+), 10 deletions(-)
```

## Findings and dispositions

Codex review 1 (`gpt-6.2-sol`, high effort, read-only) — 3 findings, all verified against the code and fixed:

| #   | Severity       | Finding                                                                                                                                                                  | Verification                                                                             | Disposition                                                                                                                                   |
| --- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Medium         | Checker stacks overlap on narrow screens: checkers were a fixed 24 px while a point column is ≈11 px wide at 320 px, so adjacent playable points are hard to tell apart. | Confirmed: `size-6` checkers in `flex-1` columns (12 points + bars + 48 px side column). | **Fixed**: checkers are `aspect-square w-full max-w-6 sm:max-w-7`, sized to their column.                                                     |
| 2   | Low            | The deciding opening die is never shown: the board rendered opening dice only in `opening`, and the deciding roll moves to `roll`.                                       | Confirmed in `board.tsx`.                                                                | **Fixed**: the opening result (with "… başlıyor.") stays visible in `roll` until the game's first roll (`lastRoll === null`); e2e asserts it. |
| 3   | Low (test gap) | The keyboard e2e step used `.focus()`, so a destination unreachable by Tab would not be caught.                                                                          | Confirmed.                                                                               | **Fixed**: the e2e reaches the source and the destination with real Tab presses and plays with Enter.                                         |

Codex follow-up review (the one allowed) — the fixes for 1–3 were checked; 2 new Low findings, both verified and fixed:

| #   | Severity       | Finding                                                                                                                                    | Verification                                                            | Disposition                                                                                                                                   |
| --- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 4   | Low            | A stack count (e.g. "10") was drawn inside a checker that is ≈7 px wide at 320 px, so the digits spilled onto the felt with poor contrast. | Confirmed: the label lived inside the column-sized checker after fix 1. | **Fixed**: the count is a separate `bg-felt-950 text-cream-50` badge beside the stack.                                                        |
| 5   | Low (test gap) | The keyboard e2e accepted any reachable destination, so one unreachable target among several would go unnoticed.                           | Confirmed.                                                              | **Fixed**: the e2e tabs through the page and asserts the set of Tab-reachable destinations equals the set of highlighted ones before playing. |

No further Codex rounds (track limit: one review plus one follow-up).
