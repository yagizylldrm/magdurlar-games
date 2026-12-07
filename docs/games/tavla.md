# Tavla (`tavla`)

Turkish backgammon for two players. Server rules: `games/tavla` (`@magdurlar/game-tavla`). View contract:
`@magdurlar/shared/games/tavla`. Board: `apps/web/src/games/tavla/board.tsx`.

## Rules as implemented

- **Board.** Points are numbered 1–24 from seat 0's perspective. Seat 0 plays white and moves 24 → 1 (home 1–6).
  Seat 1 plays black and moves 1 → 24 (home 19–24). Each side has 15 checkers.
- **Start position.** White: 2 on 24, 5 on 13, 3 on 8, 5 on 6. Black mirrors it: 2 on 1, 5 on 12, 3 on 17, 5 on 19.
- **Opening.** Each player rolls one die (`roll` action, any order). On a tie, both values stay visible and the
  next `roll` by either player clears them and starts a new opening round. The higher roller starts and then
  rolls both dice for their first turn.
- **Turn.** `roll`, one `move` per die, then `confirm`. Doubles give four moves. Moves are provisional until the
  turn is confirmed: `undo` takes back the last one and `reset` takes back all of them. Dice are never re-rolled.
  - Checkers on the bar must re-enter first (white enters on point 25 − die, black on point = die).
  - A point holding two or more opposing checkers is blocked. A single opposing checker (blot) is hit and sent to
    the bar.
  - Bearing off is allowed once all 15 checkers are home (none outside the home board, none on the bar): with the
    exact die, or with a higher die from the highest occupied point.
  - The player must use as many dice as possible. If only one of two different dice can be used, the larger must be
    used when it can. `validate` accepts a step only if it starts a legal sequence that uses the maximum number of
    dice (depth-first search over the remaining dice).
  - `confirm` is accepted only when no further step can be played. Because every accepted step starts a
    maximum-length sequence, that means all mandatory moves have been made.
  - When the roll allows no move at all, the turn passes automatically: a `turn_passed` event is recorded and
    `lastRoll.blocked` is set. After a move there is no automatic pass.
- **Game scoring.** The first player to bear off all 15 checkers **and confirm the turn** wins the game: 1 point (oyun), or 2 points (mars)
  if the loser has borne off no checkers.
- **Match.** Config `matchPoints` ∈ {1, 3, 5, 7}, default 5. After a game that does not end the match, the board
  stays visible (`phase: "gameOver"`) until either player rolls, which resets the board and makes that roll their
  opening die for the next game. The first player to reach `matchPoints` wins the match.
- **Resignation.** `resign` is allowed for either player at any time while the match is live, also out of turn,
  and concedes the **match**. Unconfirmed moves are discarded first. The outcome has `reason: "resign"`. Scores stay as they were.

## Actions and views

- Actions: `{type:"roll"}`, `{type:"move", from: 1..24 | "bar", to: 1..24 | "off", die: 1..6}`, `{type:"undo"}`,
  `{type:"reset"}`, `{type:"confirm"}`, `{type:"resign"}`. Strict Zod schemas; unknown keys are rejected.
- Config: `{ matchPoints?: 1 | 3 | 5 | 7 }`, strict, `{}` is valid.
- View (players and spectators): `colors`, `points` (24 × `{owner, count}`), `bar`, `off`, `phase`
  (`opening | roll | move | gameOver | matchOver`), `turn`, `dice` (remaining), `lastRoll`, `openingRolls`,
  `matchPoints`, `score`, `gameNumber`, `lastGame`, `resignedBy`, `draft` (during a move turn:
  `{moves, playable, canConfirm}`; otherwise null), plus `seat` and `legalSteps`.
- Tavla has no hidden information. Player and spectator views are identical except `seat` and `legalSteps`,
  which is a hint sent only to the player who is moving (empty for everyone else). The server re-validates every
  step.
- `activeSeats` returns both seats while the match is live so either player may resign; `validate` enforces the
  turn for every other action (`NOT_YOUR_TURN`).
- The server keeps the turn's starting position (`draft.start`) in the stored state; it is never sent to or
  accepted from a client. A state saved before this field existed starts a draft at its current position.
- Dice come only from the injected `rng` (`rng.int(6) + 1`); no RNG state is stored.

## Varyant kararları / Variant decisions

| #   | Decision                                                                                                                                                                                | Reason                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | **Single-die opening roll; the winner then rolls both dice** for the first turn (instead of playing the two opening dice). Ties re-roll.                                                | Common Turkish custom; specified by the track.                                             |
| 2   | **No doubling cube.**                                                                                                                                                                   | Turkish tavla is played without the cube.                                                  |
| 3   | **Mars = 2 points; no triple game** (no katmerli mars / backgammon).                                                                                                                    | Usual Turkish scoring; specified by the track.                                             |
| 4   | **Maximum-dice and higher-die rules** are enforced: a step must start a sequence using the most dice possible; if only one of two different dice can be used, the larger one.           | Standard backgammon rule, applied strictly so the server never accepts an under-used roll. |
| 5   | **Automatic pass** only when the roll allows no move, shown through `lastRoll.blocked` and a `turn_passed` event.                                                                       | Nothing to review; once a move has been made the player confirms.                          |
| 6   | **Undo within a turn, explicit confirm.** Opponent and spectators see the provisional moves; a confirmed turn is final.                                                                 | Real play showed accidental moves; see DECISIONS D15.                                      |
| 7   | **Resignation concedes the whole match**, not the current game, at any time and out of turn. Scores are left unchanged.                                                                 | Simplest outcome; matches the platform's "resign ends the session" behaviour.              |
| 8   | **Next game starts on a roll:** after a game that does not end the match, the final position stays visible until either player rolls; that roll is their opening die for the next game. | Lets both players see the result without an extra "next game" action.                      |
| 9   | **An opening tie stays visible** until the next roll, which clears both values. Either player may roll first after a tie.                                                               | Players see that they tied; no extra state or action.                                      |
| 10  | **Bearing off with several usable dice** from the same point: the board sends the smallest usable die; the server accepts any legal die.                                                | Keeps larger dice available; it is only a UI choice.                                       |

## Known limitations

- No clocks or turn timers (platform-wide).
- No spectator UI yet; `projectForSpectator` returns the public view.
