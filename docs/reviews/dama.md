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

Codex track review (`gpt-6.2-sol`, high effort, read-only) at `ab4755e`, plus one follow-up at `6d6051b`.
Every finding was reproduced before it was fixed.

| #   | Severity | Finding                                                                                                                                   | Verification                                                             | Disposition                                                                                                                                                                                                              |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Low      | `board.tsx`: squares captured by the last move had no visual highlight (only an `aria-label` hint), although the docs promise one.        | Confirmed by reading the code: `lastCaptured` fed only the label.        | **Fixed** in `6d6051b`: red tint, × marker and a `data-captured` hook. The e2e now plays a real double capture with promotion (e3–e4, e6–e5, e4×e6×e8) and checks both browsers. The follow-up review confirmed the fix. |
| 2   | Low      | No regression test for a `noMoves` win on the move that also reaches 100 quiet plies (win must take precedence over the quiet-move draw). | Confirmed as a test gap; the code (`judge`) already checks losses first. | **Fixed** in `6d6051b`: unit test "a win on the move that reaches 100 quiet plies takes precedence…".                                                                                                                    |
| 3   | Low      | Follow-up: the e2e capture assertion checked only `data-captured`, so the visible cue could regress unnoticed.                            | Confirmed: Codex deleted the tint and × and the assertion still passed.  | **Fixed**: the e2e also asserts the tint class and the × text on both boards. (No further review round: one follow-up maximum.)                                                                                          |

## Verification status

- Lint, typecheck, `bun test` (180 pass / 0 fail) and `bun run build` with the leak check pass at `6d6051b`.
- API integration (`bun run test:integration`, `5e06f65`): dama 5 pass / 0 fail. The full suite was 79 pass / 1 fail; the
  failure is the integration-owned `apps/api/test/lobby.int.test.ts` "lists the catalog with accurate availability", which
  still asserts that no catalog game is available. No engine or API code changed after this run.
- e2e (`e2e/dama.e2e.ts`): **not run.** The host disk filled up (244 MiB free) during the first attempt's image build, and
  Docker Desktop's VM filesystem has been read-only since then (image builds fail, and this track's own Postgres reports
  `Read-only file system`). Escalated to the integration agent; it needs a Docker Desktop restart.
