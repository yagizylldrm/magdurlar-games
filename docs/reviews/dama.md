# Review brief: track D, Türk Daması (`dama`)

**Scope:** `git diff feat/phase2-integration...HEAD` on branch `feat/game-draughts`. Track-owned files only:

- `games/dama/src/index.ts`: rules engine (`damaGame`, `generateMoves`, schemas, `registration`)
- `games/dama/test/dama.test.ts`: unit tests
- `packages/shared/src/games/dama.ts`: browser-safe view/action contract and pure helpers
- `apps/web/src/games/dama/board.tsx`, `options.tsx`: board UI (options: none)
- `apps/api/test/games/dama.int.test.ts`: API integration tests
- `e2e/dama.e2e.ts`: browser test
- `docs/games/dama.md`, `docs/reviews/dama.md`

**Rules implemented:** see `docs/games/dama.md`. In short: orthogonal men (forward/sideways), flying rook-like
kings, mandatory maximum capture (men and kings count equally), immediate removal of captured pieces, no
180° king reversal, end-of-move promotion, loss by no pieces / no legal move, resign, draw by agreement,
automatic draws (one king each; 100 quiet plies).

**Variant decisions:** `docs/games/dama.md#variant-decisions` (12). Note decision 8: only _forward_ man
moves reset the quiet counter (the specification's literal "no man move" would not guarantee termination).

## Focus areas

1. **Rule correctness.** `captureSequences` (DFS with immediate removal and the 180° rule; men keep man
   directions after reaching the last rank mid-capture), the maximum-capture filter and de-duplication in
   `generateMoves`, promotion only at the end of a move, the quiet-counter reset, and the order of the end
   checks in `judge`.
2. **Validation completeness.** Strict Zod schemas (`path` 2–17 integer squares 0–63, no extra keys),
   `validate` requires an exact legal path, turn order for moves, draw-offer state checks, finished games.
   Rejection messages must be Turkish and safe.
3. **Hidden information.** None by design (perfect information). The player view must equal the spectator
   view plus `seat`; no raw state field (`ply`) is projected; `EngineEvent` payloads stay server-side.
4. **Purity.** No I/O, `Date`, `Math.random` or `crypto` in `games/dama`; randomness only via `ctx.rng` in
   `setup`; state is JSON-serializable.
5. **Bundle separation.** `apps/web` imports only `@magdurlar/shared/games/dama`; the board renders only the
   projection and sends action bodies without identity fields.
6. **Test gaps.** Anything in the acceptance list or variant decisions without a positive and negative test.

## Findings and dispositions

_(Filled in after the Codex review.)_
