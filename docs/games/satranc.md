# Satranç (`satranc`)

Two-player chess. Package `games/satranc` (`@magdurlar/game-satranc`), view contract
`@magdurlar/shared/games/satranc`, board `apps/web/src/games/satranc/board.tsx`.

## Rules

Movement, check, checkmate and stalemate follow the FIDE Laws of Chess, implemented with an in-house move
generator (`games/satranc/src/chess.ts`, no libraries). It is verified by perft (start position to depth 4,
"Kiwipete" to depth 3, position 3 to depth 4).

- All move types: castling (rights held, rook on its square, empty path, king not in check, not passing
  through or landing on an attacked square), en passant (only on the move right after the double push) and
  promotion to queen, rook, bishop or knight (required exactly when a pawn reaches the last rank).
- Pinned pieces cannot move off the pin line; a king never moves into check.
- **Draw rules are platform-specific variants, not FIDE claim procedures** (see below). The game does not
  claim exact FIDE compliance for draws.

### Actions

| Action                                | Who                                             | Effect                                 |
| ------------------------------------- | ----------------------------------------------- | -------------------------------------- |
| `{type:"move", from, to, promotion?}` | side to move                                    | plays a legal move                     |
| `{type:"resign"}`                     | either player, any time                         | the opponent wins                      |
| `{type:"offerDraw"}`                  | either player, any time, if no offer is pending | records a pending offer                |
| `{type:"respondDraw", accept}`        | the opponent of the offerer                     | accept → draw; decline → offer cleared |

`activeSeats` returns both seats while the game is live (resign and draw actions are allowed off-turn);
`validate` enforces turn order for `move`.

### View

Identical for both players and spectators (perfect information); a player's view adds `seat`. Fields:
`white` (seat playing White), `fen`, `board` (64 entries, index 0 = a1, FEN piece letters or null),
`turn`, `legalMoves` (side to move; empty after the game ends), `check`, `history` (SAN with from/to),
`lastMove`, `drawOffer` (seat or null), `result` (`{winner, reason}` or null). Internal bookkeeping
(repetition keys, castling rights, clocks) is not projected separately; it is all public through `fen`.

### Outcome

Winner `[seat]` with scores 1/0, or `[]` for a draw with 0.5/0.5. `reason` is one of `checkmate`,
`resign`, `stalemate`, `repetition`, `fifty`, `material`, `agreement`.

## Varyant kararları / Variant decisions

<a id="variant-decisions"></a>

1. **Automatic draws, no claims.** Threefold repetition, the fifty-move rule and insufficient material end
   the game immediately after the move that produces them. Players never claim. _Reason:_ no clocks or
   arbiter exist on the platform, and an automatic rule cannot be abused to stall.
2. **Repetition key.** Piece placement + side to move + castling rights + an en passant file **only if an en
   passant capture is legally available** (a pawn of the side to move can capture en passant without leaving
   its own king in check), as in FIDE Article 9.2. A double push that allows no legal en passant capture
   yields the same key as the position without the en passant square. Keys are kept since the last
   irreversible move (pawn move or capture); earlier positions can never recur.
3. **Fifty moves = 100 half-moves** without a capture or pawn move. The 100th half-move ends the game.
   FIDE's 75-move rule and fivefold repetition are **not** used separately (the automatic 50-move and
   threefold rules already end the game earlier).
4. **Insufficient material** detects only K v K, K+B v K, K+N v K, and K+B v K+B with both bishops on the
   same square colour. Other dead positions (e.g. blocked pawn chains, several same-coloured bishops) are
   not detected; K+B v K+B with opposite-coloured bishops is **not** a draw.
5. **Precedence.** Checkmate and stalemate are checked first, then insufficient material, repetition and the
   fifty-move rule. A checkmate delivered on the 100th half-move wins.
6. **Random colours.** The injected `rng` chooses which seat plays White at setup.
7. **No clocks** in this phase.
8. **Resignation** is allowed for either player at any time (including off-turn) and concedes immediately.
9. **Draw offers.** Either player may offer at any time when no offer is pending (one pending offer at a
   time). The offer is cleared when the offerer's opponent moves or answers; the offerer's own move keeps it
   pending. The offerer cannot accept their own offer and cannot withdraw it. Accepting ends the game
   as a draw (`agreement`).
10. **FEN export** records the en passant square after every double push (classic FEN), whether or not a
    capture is possible; only the repetition key applies the legality filter.

## Tests

- `games/satranc/test/chess.test.ts`: perft, FEN parse/export and malformed input, SAN (castling,
  promotion, check/mate, disambiguation), repetition keys (a)–(d), insufficient material.
- `games/satranc/test/satranc.test.ts`: config and action schemas, turn order, castling, en passant,
  pins, promotion, checkmate (fool's mate), stalemate, material, precedence, threefold (a)–(e),
  fifty-move edge cases, resignation and draw flows, projections, 50 seeded random playouts (cap 6 000
  plies; termination is guaranteed by the fifty-move rule) and reproducibility.
- `apps/api/test/games/satranc.int.test.ts`: private delivery, rejections (out of turn, illegal,
  malformed, wrong session, stale), fool's mate to completion and room reset, draw and resign flows,
  restart and `game:sync`.
- `e2e/satranc.e2e.ts`: two browsers, a declined draw offer through the confirm step, fool's mate
  through the UI, per-version DOM/projection comparison and private addressing.
