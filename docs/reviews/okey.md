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

_To be filled after the Codex review._
