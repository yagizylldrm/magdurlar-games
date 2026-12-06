# Türk Daması (`dama`)

Server-authoritative implementation of Turkish draughts for two players. Rules live in `games/dama`
(pure functions, no I/O), the browser-safe view contract in `packages/shared/src/games/dama.ts`, and the
board in `apps/web/src/games/dama/`.

## Rules as implemented

- **Board.** 8×8, all 64 squares used. Squares are indices `rank * 8 + file` (0 = a1, 63 = h8).
  White starts with 16 men on ranks 2–3, Black with 16 men on ranks 6–7. White moves first.
- **Men (taş)** move one square forward or sideways onto an empty square, never backwards or diagonally.
  They capture by jumping forward or sideways over an adjacent enemy piece onto the empty square directly
  behind it.
- **Kings (dama)** move any distance orthogonally (like a rook). They capture by jumping over exactly one
  enemy piece at any distance, with only empty squares between, and may land on any empty square beyond it
  up to the next piece or the edge.
- **Capturing** is mandatory, and only sequences that capture the maximum number of pieces are legal.
  Multi-captures continue until no further capture is possible from the landing square.
- **Promotion.** A man that ends its move on the last rank becomes a king.
- **End of game.**
  - A player whose opponent has no pieces, or whose opponent (to move) has no legal move, wins.
  - Resignation (any time, also off-turn) concedes the game.
  - Draw by agreement: offer, then the opponent accepts or declines.
  - Automatic draws: one king each, or 100 plies without progress (see below).
- **Outcome.** Winner `winnerSeats: [seat]`, scores 1/0. Draw `winnerSeats: []`, scores 0.5/0.5. `reason` is one
  of `noPieces`, `noMoves`, `resign`, `agreement`, `kingVsKing`, `quietMoves`.

## Actions

| Action                             | Who / when                                                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `{ type: "move", path: Square[] }` | The side to move. `path` is the start square followed by every landing square and must equal one legal move exactly (2–17 squares). |
| `{ type: "resign" }`               | Either player while the game is live.                                                                                               |
| `{ type: "offerDraw" }`            | Either player while no offer is pending.                                                                                            |
| `{ type: "respondDraw", accept }`  | The offerer's opponent while an offer is pending.                                                                                   |

`activeSeats` returns both seats while the game is live, so resign and draw actions work off-turn;
`validate` returns `NOT_YOUR_TURN` for an out-of-turn `move`. Config is `{}` (no options; the strict schema
rejects any key). Rejection messages are Turkish and player-facing.

## View (players and spectators)

`white` (seat), `board` (64 × `{color, king} | null`), `turn` (seat), `legalMoves: {path, captures}[]` for the
side to move (maximum-capture rule applied, empty once over), `lastMove: {path, captured} | null`,
`drawOffer` (seat or null), `quietPlies`, `result: {winner, reason} | null`. Players additionally get `seat`.
Dama is a perfect-information game: the player view equals the spectator view plus `seat`. The stored
state's `ply` counter is not projected.

## Board UI

An 8×8 grid of buttons (Turkish `aria-label`s such as "d4, beyaz taş, oynanabilir"), oriented so the
player's own colour is at the bottom (spectators see White at the bottom). Select a piece, then step
through landing squares; the UI filters `legalMoves` by the selected prefix, highlights legal targets and
the pieces a capture in progress will take, and sends the action once a full legal path is entered. Last
move and captured squares are highlighted. Draw offer/answer and resign (with a confirmation step) are
buttons. Hooks for tests: `data-testid="dama-board" | "square" | "dama-resign" | "dama-confirm-resign" |
"dama-offer-draw" | "dama-accept-draw" | "dama-decline-draw" | "dama-status"`, plus `data-square`,
`data-piece` (`w`, `W`, `b`, `B` or empty), `data-target` and `data-selected` on squares.

## Termination

Guaranteed. The quiet counter resets only on a capture (at most 31 before one side has no pieces) or a
forward man move (at most 6 + 5 per file and colour, 176 in total), and 100 consecutive quiet plies end
the game in a draw. So no game exceeds (31 + 176 + 1) × 100 = 20 800 plies; the playout tests use this
as their hard cap.

<a id="variant-decisions"></a>

## Varyant kararları / Variant decisions

Turkish draughts rules differ between sources. Each decision below has a dedicated unit test in
`games/dama/test/dama.test.ts` (`describe("variant decisions")` unless noted).

1. **Maximum capture counts men and kings equally**, with free choice among maximal sequences. _Reason:_
   the common Turkish federation rule; no piece-value weighting. _Test:_ "maximum capture: men and kings
   count equally…" and "a shorter capture is rejected even from the same piece".
2. **Captured pieces are removed immediately** as they are jumped, so a later leg may cross a square
   where a piece was just captured; no piece can be captured twice. _Reason:_ the Turkish rule, unlike
   international draughts. _Test:_ "captured pieces are removed immediately…" (a 5-piece capture that
   exists only with immediate removal).
3. **No 180° reversal** by a king within a capture sequence (90° turns are allowed). _Reason:_ standard
   Turkish rule. _Test:_ "a king may not reverse 180° within a capture".
4. **Promotion at the end of the move.** A man reaching the last rank mid-capture continues as a man
   (sideways captures only) and is crowned when the move ends. _Reason:_ track specification. _Test:_ "a man
   reaching the last rank mid-capture continues as a man…".
5. **Flying kings** move and capture at any orthogonal distance and may land on any empty square beyond
   the captured piece; the landing square is the player's choice and is explicit in `path`. _Test:_ "kings
   fly…" and `describe("kings")`.
6. **Automatic draw with one king each** (each side has exactly one piece and both are kings). _Test:_
   "automatic draw: one king each" (also: king + man vs king and man vs man are not draws).
7. **Automatic draw after 100 quiet plies** (50 moves per side). _Test:_ "automatic draw: 100 plies…".
8. **Only forward man moves count as progress.** The quiet counter resets on a capture or a man moving
   forward; a sideways man move counts as quiet. _Reason:_ the specification says "no capture and no man
   move", but sideways man moves can repeat forever, which would break the guaranteed termination the
   specification also requires. Counting only forward man moves is the simplest rule-conforming reading
   that keeps termination guaranteed. _Test:_ "progress resets the quiet counter only for captures and
   forward man moves". **Approved by the integration agent as a platform variant (D14).**
9. **No pieces or no legal move means a loss**, checked for the opponent after every move, before the
   automatic draws. _Test:_ "a side with no pieces loses", "a side with no legal move loses".
10. **Random colours, White first.** The injected `rng` picks White's seat at setup. _Test:_ "colours are
    assigned by the rng and White always moves first".
11. **Draw offers** follow the chess track: one pending offer at a time; the offerer cannot answer it; the
    offer is cleared when the offerer's opponent moves (implicit decline) or answers, and the offerer's
    own moves keep it pending. Offers are not rate-limited. _Test:_ `describe("resign and draw by agreement")`.
12. **Resignation off-turn** is allowed and ends the game immediately. _Test:_ "resign concedes, off-turn too".

## Known limitations

- No clocks or turn timers (platform-wide); idle players are handled by the room idle rules.
- No move-repetition rule: repetition is bounded by the 100-ply quiet-move draw instead.
- No spectator UI yet; `projectForSpectator` returns the public view.
