# Review brief — Track B Satranç

**Scope:** `git diff feat/phase2-integration...HEAD` on branch `feat/game-chess`.

Files (all track-owned):

- `games/satranc/src/{chess.ts,index.ts}` — move generator, FEN, SAN, repetition keys, material, game definition.
- `games/satranc/test/*` — unit tests.
- `packages/shared/src/games/satranc.ts` — view/action types and browser-safe helpers.
- `apps/web/src/games/satranc/{board,pieces,options}.tsx` — board UI.
- `apps/api/test/games/satranc.int.test.ts`, `e2e/satranc.e2e.ts` — integration and e2e tests.
- `docs/games/satranc.md`, this file.

## Rules implemented

FIDE movement, check, checkmate, stalemate; castling with full conditions, en passant, promotion (q/r/b/n,
required on the last rank); automatic draws by threefold repetition, fifty moves and insufficient material;
draw by agreement and resignation. Perft-verified. See `docs/games/satranc.md`.

## Variant decisions

See `docs/games/satranc.md#variant-decisions` (10 items): automatic (unclaimed) draws; en passant legality in
repetition keys; no 75-move/fivefold rules; limited dead-position detection; mate/stalemate precedence over
automatic draws; random colours; no clocks; resign any time; draw-offer lifecycle (one pending, cleared by the
opponent moving or answering, no withdrawal); classic FEN en passant field.

## Focus areas

1. **Rule correctness:** castling rights updates (rook captured on its corner), en passant legality
   (discovered checks along the rank), promotion validation, SAN disambiguation and check suffixes,
   repetition-key handling and the reset of the key list on irreversible moves, end-condition precedence.
2. **Hidden information:** none by design; confirm the projection exposes nothing beyond the public position
   (no internal keys), and player/spectator views are equal apart from `seat`.
3. **Validation completeness:** strict Zod schemas (actions, empty config); `validate` vs `apply`
   consistency (apply throws only for moves `validate` rejects); off-turn actions; draw-offer edge cases;
   actions after the game ends.
4. **Purity:** no I/O, `Date`, `Math.random` or `crypto` in rules; randomness only from `ctx.rng` in setup;
   JSON-serializable state.
5. **Bundle separation:** `apps/web` imports only `@magdurlar/shared/games/satranc`; no engine/game imports;
   no inline `style` (CSP).
6. **Test gaps:** anything in the acceptance list not covered positively and negatively.

## Findings and dispositions

_(filled in after the Codex review)_
