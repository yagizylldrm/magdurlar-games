# Okey ve 101 Okey (`okey`, `okey-101`)

Server rules live in `games/okey` (pure, no I/O). The browser-safe contract (tile encoding, meld analysis,
views and action types) is `@magdurlar/shared/games/okey`. The board is `apps/web/src/games/okey/board.tsx`.

## Tiles

- 106 tiles: 4 colours (sarı 0, mavi 1, siyah 2, kırmızı 3) × numbers 1–13 × 2 copies, plus 2 false jokers.
- Tile id `colour * 26 + copy * 13 + (number - 1)` for ids 0–103; ids 104 and 105 are the false jokers.
- **Gösterge (indicator):** drawn at random from the shuffled set with the injected `rng`; a false joker is
  redrawn. The **okey** (wild tile) is the indicator's colour with number + 1 (13 wraps to 1).
  False jokers are not wild: they stand for the okey's colour and number.
- **Runs:** 3+ tiles of one colour with consecutive numbers. 1 may follow 13 (12-13-1); nothing follows that 1
  (13-1-2 is invalid). **Sets:** 3–4 tiles of one number in different colours. Okey tiles are wild in both.
- **Pairs:** two identical tiles (same colour and number); an okey tile matches anything.

## Okey (`okey`)

- Config: `{ startingPoints: 10 | 20 | 30 }`, default 20.
- The dealer is random for the first hand and then rotates every hand. The seat after the dealer gets 15
  tiles and starts by discarding without drawing; the others get 14. The rest is the closed stock (48 tiles).
- Turn: `{type:"draw", from:"stock"}` or `{type:"draw", from:"discard"}` (the previous seat's last
  discard), then `{type:"discard", tile}`.
- Finish: `{type:"finish", discard, groups}` discards the 15th tile and groups the other 14 into runs and
  sets, or into exactly 7 pairs. Every other player loses 2; ×2 when the discard is an okey tile; ×2 for
  7 pairs; the multipliers stack.
- If a non-finishing discard leaves the stock empty, the hand is void: no score change, redeal.
- The game ends when a seat reaches 0 or below; the highest points win and ties share the win.

## 101 Okey (`okey-101`)

- Config: `{ pairs: boolean, hands: 1 | 3 | 5 | 7 | 9 | 11 }`, defaults `false` and 5. The opening
  threshold is fixed at 101. With `pairs`, partners sit opposite (seats 0 & 2 vs 1 & 3).
- The seat after the dealer gets 22 tiles and starts without drawing; the others get 21; stock 20 tiles.
- Turn: `{type:"draw"}`, then any table actions, then `{type:"discard", tile}`. Instead of drawing, a
  player may take the previous seat's last discard only while using it in the same action:
  `{type:"takeAndOpen", melds}` or `{type:"takeAndLayoff", meldId}`.
- Table actions: `open {melds}`, `layNew {melds}`, `layoff {tile, meldId}`, and
  `finish {melds?, layoffs?, discard}` (lay everything, then discard the last tile).
- Opening (açma): runs and sets totalling at least 101, or at least 5 pairs.
- Penalties (+101 to the score, lower is better): discarding a tile that could be laid off on a run or set
  on the table (işlek taş) by a player who has opened; discarding an okey tile without finishing.
- End of hand: finisher −101; unopened players +202; opened players the sum of the tiles left in hand
  (an okey counts 101), doubled if they opened with pairs. A final okey discard doubles every result;
  _elden bitme_ (opening in the finishing turn) doubles again. On stock exhaustion nobody gets −101.
- After `hands` hands the lowest total wins; in pairs mode the lowest team total wins and the outcome
  carries `teamScores`.

## Views

- Public: `variant`, `dealer`, `turn`, `phase` (`draw` | `discard` | `complete`), `indicator`,
  `okey`, `stockCount`, `discards` (per seat, face up), `rackCounts`, `lastHand`, `handNumber`;
  Okey adds `points` and `startingPoints`; 101 adds `table`, `opened`, `scores`, `teamScores`,
  `teams`, `hands` and `lastPenalty`.
- Player views add `seat`, `rack` and the server-computed hint `canTakeDiscard`. Racks and the stock order
  are never sent to anyone else. Rack ordering is client-only state.

## Varyant kararları / Variant decisions

### Okey

1. **Indicator redraw:** the gösterge is drawn at random from the shuffled set; a false joker is redrawn
   until a real tile comes up. _Reason:_ a false joker has no colour or number to derive the okey from.
2. **12-13-1 allowed, 13-1-2 not:** a 1 may follow 13 only as the last tile of a run.
   _Reason:_ the most common club rule.
3. **Finish scoring:** −2 for every other player; ×2 if the final discard is an okey tile (a real wild tile,
   not a false joker); ×2 for 7 pairs; the two stack (×4). The finisher's points do not change.
   _Reason:_ the spec's simplest consistent point scheme.
4. **Seven pairs:** exactly 7 groups of 2; pairs and melds are not mixed in one finish; an okey tile pairs
   with anything (two okeys may form a pair). _Reason:_ standard "çifte gitme" without declaration.
5. **Stock exhaustion:** when a non-finishing discard leaves the stock empty, the hand is void and re-dealt
   with no score change. The player who drew the last stock tile may still finish instead of discarding.
   _Reason:_ spec; the trigger point is the simplest unambiguous one.
6. **Dealer rotation:** the dealer rotates after every hand, void hands included.
7. **No gösterge bonus or side rules:** no points for showing the indicator, no penalty for discarding an
   okey, no declaration of going for pairs. _Reason:_ spec decision.
8. **Starting points 10/20/30 (default 20):** the game ends after the finish that brings any seat to 0 or
   below; the highest points win, ties share the win.
9. **Taking a discard:** only the previous seat's last discard can be taken (play passes from seat s to s+1).

### 101 Okey

1. **Fixed threshold of 101:** not configurable; the strict config schema rejects `openThreshold`.
2. **Pair opening with ≥ 5 pairs.** An opening is a single action and may not mix pairs with runs or sets.
3. **Meld values for the opening:** tiles count their number; an okey counts as the tile it stands for; a
   1 played after 13 counts 1. If wild tiles make a group ambiguous, the highest-valued reading is used: the
   best run position (ties keep the higher position), and a group that is both a set and a run (e.g. a 1 and
   two okeys) counts as whichever is worth more (a set on a tie). _Reason:_ deterministic and favourable to
   the player; avoids a client-chosen layout.
4. **Who may extend what:** players who opened with runs or sets lay new runs or sets and add tiles to any
   run or set on the table. Players who opened with pairs may lay new pairs and new runs or sets and add
   tiles to runs or sets. Pairs are never extended. A wild tile laid off on a run goes to the high end when
   possible, otherwise to the low end.
5. **Jokers on the table cannot be swapped back.**
6. **Taking a discard only together with using it** (`takeAndOpen`, `takeAndLayoff`). For a player who has
   already opened, `takeAndOpen` lays new melds containing the taken tile (no threshold).
   _Reason:_ the spec names only these two compound actions; this keeps a taken tile always used.
7. **First turn:** the 22-tile player starts in the post-draw phase and may open or lay before discarding.
8. **Keeping a discard:** table actions must leave at least one tile in the rack; a discard that empties the
   rack is a finish (equivalent to `finish` with no melds or layoffs).
9. **Penalties (+101, added to the score immediately):** işlek is checked on every non-finishing discard by
   a player who had opened before that discard; discarding an okey tile without finishing costs +101 for
   any player. The two do not stack: at most +101 per discard. The final finishing discard is never
   penalised.
10. **End-of-hand scoring:** finisher −101; unopened +202; opened players the sum of the tiles left
    (okey 101, false joker the okey's number), ×2 if they opened with pairs. A final okey discard doubles
    every result (finisher −202); _elden bitme_ (the finisher opened during the finishing turn, whether in
    the same `finish` action or with an earlier `open` that turn) doubles again; the two stack (×4).
11. **Stock exhaustion:** the hand ends after the discard that follows drawing the last stock tile; nobody
    scores −101, everyone else scores as in 10, without multipliers. It counts as one of the `hands`.
12. **Pairs mode:** each seat is scored individually as above (the finisher's partner too); the team total
    is the sum of the partners' scores, and the lowest team total wins (both partners are winners).
13. **Hands 1/3/5/7/9/11 (default 5).** After the last hand the lowest total wins; ties share the win.
