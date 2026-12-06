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

### Round 1 (Codex, at `c4a6ad5`)

| #   | Severity | Finding                                                                                                                                                                                                                             | Verified                                                                                     | Disposition                                                                                                                                                                                                                                                                                                                                             |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Medium   | After the game ends, the room page (`apps/web/src/pages/room.tsx`, `showTable`) unmounts the board once the room is `WAITING`, so the chess result banner, final board and move list disappear and the e2e assertions on them race. | Yes (`showTable = message && (room.status === "IN_GAME" \|\| message.status === "ACTIVE")`). | **Track side fixed:** the e2e now checks the room's result panel and the reason/SAN on the last received projection; the board's banner test id renamed to `chess-result` (it collided with the room's `game-result`). **Shared-file request** to the integration agent: keep the finished game's board visible (read-only) until the next game starts. |
| 2   | Low      | A draw confirmation opened before the opponent's offer arrives stays usable and sends a rejected `offerDraw`.                                                                                                                       | Yes (confirm state not tied to `drawOffer`).                                                 | **Fixed:** the draw confirmation is dropped while an offer is pending.                                                                                                                                                                                                                                                                                  |
| 3   | Low      | `parseFen` accepts non-numeric counters (NaN → null after JSON) and an en passant square with no capturable pawn.                                                                                                                   | Yes. Only tests and setup (fixed start FEN) use it.                                          | **Fixed:** counters must be 0–9999 digits, exactly one king per side, and the en passant square must be empty, on the right rank for the side to move, with the double-pushed pawn in front and its origin empty. Tests added.                                                                                                                          |
| 4   | Low      | No test catches removing the repetition-key reset on irreversible moves.                                                                                                                                                            | Yes.                                                                                         | **Fixed:** the capture and pawn-move tests now assert that the key list resets to one entry.                                                                                                                                                                                                                                                            |
| 5   | Low      | The 50-seed playout can exceed Bun's default 5 s timeout under load.                                                                                                                                                                | Plausible (1.4 s alone; slower under parallel load).                                         | **Fixed:** explicit 30 s timeout on that test.                                                                                                                                                                                                                                                                                                          |
| 6   | Low      | `docs/games/satranc.md` fails `bun run lint` (Biome formats Markdown).                                                                                                                                                              | Yes.                                                                                         | **Fixed:** formatted with Biome.                                                                                                                                                                                                                                                                                                                        |

### Round 2 (Codex follow-up, at `37a1d21`) — last allowed round

Confirmed fixes 3–6; #1 is fixed on the track side, and the room behaviour remains a shared-file request.

| #   | Severity | Finding                                                                                                                | Verified                                | Disposition                                                                                           |
| --- | -------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 7   | Low      | A draw confirmation opened before an incoming offer reappears after that offer is cleared by a move (follow-up to #2). | Yes (confirm state survived the offer). | **Fixed:** the stored confirmation is cleared when an offer arrives.                                  |
| 8   | Low      | `parseFen` capped counters at four digits, so a FEN exported at move 10000 could not be re-imported.                   | Yes.                                    | **Fixed:** counters accept any safe non-negative integer; round-trip test at move 9999 → 10000 added. |
