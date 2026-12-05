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

_Filled in after the Codex review._
