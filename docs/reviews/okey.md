# Track E review brief: Okey ve 101 Okey

**Scope:** `git diff feat/phase2-integration...HEAD` on branch `feat/game-okey`.

Files (all track-owned):

- `packages/shared/src/games/okey.ts`: tile encoding, okey derivation, meld analysis (`analyzeRun`,
  `analyzeSet`, `analyzePair`, `extendMeld`, `meldValue`, `openingValue`), config/action/view types.
- `games/okey/src/{common,okey,okey101,solver,index}.ts`: deal, the two definitions, a pure solver used by the
  directed test strategies.
- `games/okey/test/*`: unit tests, hand-built scenarios, seeded playouts, non-interference.
- `apps/web/src/games/okey/{board,options}.tsx`: board and room options.
- `apps/api/test/games/okey.int.test.ts`, `e2e/okey.e2e.ts`.
- `docs/games/okey.md` (rules and variant decisions).

## Rules implemented

See `docs/games/okey.md`. Okey: draw/take then discard, finish with melds or 7 pairs, −2 per other player
with ×2 (okey discard) and ×2 (pairs) stacking, void hand on stock exhaustion, game ends at ≤ 0.
101: opening ≥ 101 or ≥ 5 pairs, işleme, take-only-with-use, işlek and okey-discard penalties, end-of-hand
scoring with okey-discard and elden multipliers, stock exhaustion, team totals in pairs mode.

## Variant decisions

`docs/games/okey.md#varyant-kararları--variant-decisions`: 9 for Okey, 13 for 101.

## Focus areas

1. **Rule correctness:** run analysis with wilds and the 12-13-1 wrap (`placeRun`/`analyzeRun`), lay-off
   positions (`extendMeld`), opening validation (`layGroups`), elden detection (`openedThisTurn`), the
   end-of-hand multipliers (`settleHand`), and void and stock-exhaustion triggers.
2. **Hidden information:** racks and stock appear only in the owner's `projectForPlayer`; `EngineEvent`
   payloads (which include racks at the end of a hand) stay server-side. `canTakeDiscard` uses only public
   data. Non-interference tests permute other racks and the stock.
3. **Validation completeness:** strict Zod schemas; `perform` in 101 validates on a JSON copy, then
   `apply` re-runs it and throws if the validated action fails; Okey's `validate` and `apply` share
   `classifyFinish`. Every rejection message is Turkish and reveals no hidden tiles.
4. **Purity:** no `Date`, `Math.random` or I/O in `games/okey`; the only randomness is `ctx.rng` in
   `setup` and in `apply` (redeal).
5. **Bundle separation:** `apps/web` imports only `@magdurlar/shared/games/okey`; the shared module holds
   public rules only.
6. **Test gaps:** uniform random Okey playouts don't terminate (by design); completion is shown by a
   directed strategy (16 seeds, ≤ 10% give-ups allowed, 0 observed) and by hand-built scenarios.

## Findings and dispositions

Codex review 1 (`gpt-6.2-sol`, reasoning high, read-only) on `e4b5168`: 4 findings, all verified and fixed.

| #   | Severity | Finding                                                                                                                                                                     | Verification                                                                       | Disposition                                                                                                                                                             |
| --- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | P2       | `analyzeRun` took the highest start, not the highest value: Y11-12-13 + okey scored 37 (11-12-13-1) instead of 46 (10-11-12-13), so a legal 109-point opening was rejected. | Reproduced: start 11 was chosen because a 1 after 13 counts 1.                     | **Fixed**: every valid start is scored by `meldValue`, the highest value wins (ties keep the higher start). Regression test "wild tiles take the highest-valued shape". |
| 2   | P2       | `analyzeMeld` checked sets first: a 1 with two okeys counted as a set of ones (3) instead of the run 12-13-1 (26).                                                          | Reproduced.                                                                        | **Fixed**: when a group is both a set and a run the higher-valued shape is used (a set on a tie). Same regression test; variant decision 101-3 updated.                 |
| 3   | P3       | Board: after opening with pairs, a valid mixed lay-down (pair + run) was labelled "Gruplar karışık veya geçersiz".                                                          | Confirmed in `board.tsx`: the opening-total text was shown for opened players too. | **Fixed**: an opened player sees only "Açtın: …"; the opening total and the mixed-group warning show only before opening.                                               |
| 4   | P3       | Board: the move-left/right arrows moved a tile through hidden grouped tiles, so the visible order did not change.                                                           | Confirmed: `move` indexed `displayOrder` (grouped tiles included).                 | **Fixed**: the selected tile swaps with its adjacent visible (ungrouped) tile.                                                                                          |

Codex follow-up review (the one allowed) on `94ca8f1`: confirmed findings 1–4 fixed; 3 new findings, all verified and fixed.

| #   | Severity | Finding                                                                                                                           | Verification                                                   | Disposition                                                                                              |
| --- | -------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 5   | P3       | Board: the "Yandaki taşı gruba ekle" toggle stayed on across turns and silently added a later, different side discard to a group. | Confirmed: the toggle was a boolean, reset only by "Grup yap". | **Fixed**: the toggle stores the chosen tile id and applies only while that same tile is still takeable. |
| 6   | P3       | The tie-break test used a non-tie (Y3 + two okeys: run 12 vs set 9).                                                              | Confirmed.                                                     | **Fixed**: added Y12 + two okeys (set 36 vs run 36) asserting the set.                                   |
| 7   | P3       | The review table failed `bun run lint` (Biome markdown formatting).                                                               | Reproduced with `bun run lint`.                                | **Fixed**: formatted with Biome.                                                                         |
