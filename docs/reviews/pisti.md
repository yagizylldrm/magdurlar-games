# Review brief — Track A Pişti

## Scope

`git diff feat/phase2-integration...HEAD` on branch `feat/game-pisti`:

- A1 card foundation (`51df4eb`): `packages/shared/src/games/cards.ts` (+ `packages/shared/test/games/cards.test.ts`),
  `apps/web/src/games/cards/{playing-card,card-row}.tsx`.
- Rules: `games/pisti/src/{index,rules}.ts`, `games/pisti/test/{helpers,pisti.test}.ts`.
- Contract: `packages/shared/src/games/pisti.ts`.
- Web: `apps/web/src/games/pisti/{board,options}.tsx`.
- API integration test: `apps/api/test/games/pisti.int.test.ts`. e2e: `e2e/pisti.e2e.ts`.
- Docs: `docs/games/pisti.md`, this file.

## Rules implemented

See `docs/games/pisti.md`: 2 seats, or 4 as partners or individuals (3 refused); random first dealer and
rotation; 3 face-down + 1 face-up opening table; 4-card deals until the stock is empty; capture by matching rank
or Vale; pişti 10, Vale piştisi 20; remainder to the last capturer; hand scoring (As 1, Vale 1, ♣2 2, ♦10 3,
majority 3, pişti points); target 51/101/151 (default 101).

## Variant decisions (12)

Listed in `docs/games/pisti.md#variant-decisions`: default 101 with 51/151; random first dealer + rotation;
opening-Vale reshuffle (with a defensive bound); Vale on a lone non-Vale is not a pişti; final-play pişti not
scored; majority tie scores nothing; tie at/above target plays on; partner pooling; 4-player individual mode;
one-at-a-time dealing after the dealer; per-hand pişti counts and `lastCapture` semantics; remainder fallback.

## Focus areas

1. **Rule correctness**: capture/pişti conditions in `apply` (`pileBefore === 1`, `matches`, `handOver`), the
   final-play boundary, re-deal and end-of-hand ordering, dealer rotation and the opening-Vale loop.
2. **Hidden information**: `publicView` / `projectForPlayer` must never expose other hands, the stock, the
   face-down cards or captured cards; `tableTop` must be null when only face-down cards could be on top.
   Rejection messages must not reveal hidden cards.
3. **Validation completeness**: strict config and action schemas, `validate` order (phase, turn, ownership).
4. **Purity**: no I/O, `Date`, `Math.random` or `crypto` in `games/pisti/src`; JSON-serializable state; no RNG state.
5. **Bundle separation**: `apps/web` imports only `@magdurlar/shared/games/{cards,pisti}`; no inline `style`.
6. **Test gaps**: the unit tests (rules, 240 seeded playouts, projections, non-interference), the API test and
   the e2e test against the required list in `docs/phase2/tracks/A-pisti.md`.

## Findings and dispositions

### Round 1 (Codex `gpt-6.2-sol`, high; reviewed `669e687`)

| #   | Severity | Finding                                                                                                                                                                        | Verified                                        | Disposition                                                                                                                                                                                                                  |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Medium   | `lastHand` exposed `clubTwo`/`diamondTen`/`aces`/`vales` per side, telling which side took a specific (possibly face-down) card.                                               | Yes                                             | **Fixed** in `dbb136b`: the public breakdown has only `cardPoints` (derivable from public scores anyway); per-card detail stays in the server-side `hand_scored` event. Unit test added.                                     |
| 2   | Medium   | The deciding hand's breakdown is not visible once the match completes: the room returns to `WAITING` and `room.tsx` unmounts the board, showing only the generic `GameResult`. | Yes (`apps/web/src/pages/room.tsx` `showTable`) | **Not fixed here; shared-file request.** `room.tsx` is integration-owned and the behaviour is platform-wide. Suggestion: keep rendering the board read-only for a completed session (or let boards supply a result summary). |
| 3   | Medium   | The 240-seed playout test can exceed Bun's default 5 s timeout under load.                                                                                                     | Yes (≈4–5 s alone)                              | **Fixed**: explicit 60 s timeout.                                                                                                                                                                                            |
| 4   | Low      | e2e card-identity check used `ownGameMessages`' per-version deduplicated list, so a same-version push could be skipped.                                                        | Yes                                             | **Fixed**: identities are checked against every captured push and sync from `gameMessages`.                                                                                                                                  |
| 5   | Low      | The playout cap was documented as a guaranteed termination bound, but repeated exact ties can extend a match indefinitely.                                                     | Yes (in principle)                              | **Fixed (docs)**: termination is with probability 1; the cap is a test budget over fixed, deterministic seeds.                                                                                                               |

### Round 2 (follow-up on `dbb136b`)

| #   | Severity | Finding                                                                                                                                      | Verified                                         | Disposition                                                                                                               |
| --- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | Medium   | `publicView` spread stored `lastHand` rows, so a breakdown saved in the old format would still expose per-card fields and lack `cardPoints`. | Yes (no such rows exist: the branch is unmerged) | **Fixed** in `bb13dea`: `projectBreakdown` copies only public fields and derives a missing `cardPoints`. Unit test added. |
| 2   | Medium   | Finding 2 of round 1 remains (board unmounted after completion).                                                                             | Yes                                              | **Open; shared-file request** to the integration agent (`room.tsx`).                                                      |
| 3   | Low      | The test comment said repeated ties need equal hand totals; ties are on cumulative scores.                                                   | Yes                                              | **Fixed** (comment).                                                                                                      |

No further Codex rounds (limit reached).
