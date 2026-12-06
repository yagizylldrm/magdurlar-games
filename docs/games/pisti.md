# Pişti (`pisti`)

Server-authoritative Pişti for 2 players, or 4 players as partners (default) or individuals. Rules live in
`games/pisti/src/rules.ts`; the browser-safe contract is `packages/shared/src/games/pisti.ts` (card codes in
`packages/shared/src/games/cards.ts`); the board is `apps/web/src/games/pisti/board.tsx`.

## Rules as implemented

- **Deck and seats.** One 52-card deck. 2 or 4 seats; 3 is refused with "Pişti 2 veya 4 kişiyle oynanır."
  With 4 seats and `partners: true` (default) seats 0 & 2 play against 1 & 3 (`oppositePartners`); with
  `partners: false` each seat is its own side. With 2 seats `partners` has no effect.
- **Config.** `{ partners: boolean = true, targetScore: 51 | 101 | 151 = 101 }`, strict; `{}` is valid.
- **Dealer.** The first dealer is `rng.int(seatCount)` in `setup`; each later hand's dealer is the next seat.
  The dealer is public.
- **Deal.** Shuffle with `rng.shuffle`. Four cards go to the table: three face down, the fourth face up on
  top. Then each seat receives four cards, one at a time, starting with the seat after the dealer. When every
  hand is empty and the stock is not, four more cards go to each seat the same way; the table is not refilled.
  2 players get 6 deals per hand, 4 players get 3.
- **Opening Vale.** See the variant decisions.
- **Play.** The seat after the dealer leads; play passes from seat s to s+1. A played card whose rank matches
  the top card, or any Vale, takes the whole pile (including the face-down opening cards). A card played on
  an empty pile just lies there, even a Vale.
- **Pişti.** Taking a pile of exactly one card with a matching rank: 10 points. A Vale on a lone Vale: 20.
  The opening table has four cards, so the first capture of a hand is never a pişti.
- **End of hand.** After the last card, the cards left on the table go to the last capturer (not a pişti).
- **Hand scoring** per side: each As 1, each Vale 1, Sinek 2 (♣2) 2, Karo 10 (♦10) 3, the card majority 3,
  each pişti 10, each Vale piştisi 20. The fixed card points total 13 per hand.
- **Game end.** After a hand, if some side has at least `targetScore` and the highest score is unique, that
  side wins. Outcome: `winnerSeats` are the winning side's seats; `scores` are per seat (a partner's score is
  the side's pooled score); `teamScores` per team are set only in partner mode.
- **Termination.** Every hand plays all 52 cards and awards the 13 fixed points, so total score grows every
  hand and some side reaches any target in a bounded number of hands. Only an exact tie at the top can extend
  the match (variant decision 7); repeated exact ties are possible in principle, so termination holds with
  probability 1 rather than by a hard bound. The unit-test step cap is a test budget over fixed seeds. At least one capture happens every hand: the face-up top card is never a
  Vale and at most three Vales lie face down, so at least one Vale is played from a hand onto a non-empty
  pile.

## Hidden information

- Hidden: every hand except the owner's, the stock, the three face-down opening cards (even after they are
  captured) and the captured piles (only their counts are public, including to the side that owns them).
- Public view: `phase`, `seatCount`, `partners`, `sideOfSeat`, `targetScore`, `dealer`, `turn`, `handNumber`,
  `tableTop`, `tableCount`, `faceDownCount`, `stockCount`, `handCounts`, `capturedCounts`, `pistis`, `scores`,
  `lastHand` (per-side breakdown of the previous hand: cards, card-point subtotal, majority, pişti points and total; never which side took a specific card) and `lastCapture`. Only the top card of the pile is shown.
- The player view adds `seat` and the seat's own `hand`, sorted by suit then rank.
- `EngineEvent` payloads (cards captured, remainder, voided pişti) stay on the server.
- Rejections are Turkish and reveal nothing: "Sıra sizde değil.", "Bu kart elinizde değil.", "Oyun bitti."

<a id="variant-decisions"></a>

## Varyant kararları / Variant decisions

1. **Target score 101 by default; 51 and 151 selectable.** 101 is the most common target in Turkish home
   play; 51 gives a short game and 151 a long one.
2. **Random first dealer, then rotation.** The first dealer is drawn with `rng.int`; the deal then passes to
   the next seat each hand, so dealing advantage is shared deterministically and the dealer is public.
3. **Opening-Vale reshuffle.** If the face-up top card of the opening table is a Vale, it goes back into the
   stock at a uniformly random position (`rng.int(stock.length + 1)`) and the next stock card is turned up;
   this repeats until the top card is not a Vale. The face-down cards are never inspected or swapped. This is
   done before the hands are dealt (the stock then holds 48 cards). A defensive guard after 1000 rounds swaps
   in the first non-Vale stock card; it cannot trigger in practice. Reason: a Vale on top would hand the
   leader a free capture of four cards.
4. **A Vale on a lone non-Vale is a plain capture, not a pişti.** Only a matching rank makes a pişti; the
   Vale's capture-anything power does not.
5. **A pişti with the last card of the hand is not scored.** The play that empties the last hand when the stock
   is empty is a plain capture (it also takes nothing more, since the pile is then empty). Every earlier pişti,
   including those on the last deal, scores normally. Reason: the last player would otherwise get a near-free
   pişti from the forced final card.
6. **A card-majority tie awards nothing.** The 3 points go only to a unique maximum card count, also with four
   individual sides.
7. **A tie at or above the target plays another hand**, until one side is strictly ahead and at or above the
   target.
8. **Partner pooling.** Partners share one captured pile, one pişti count and one score; the card majority is
   compared between sides, not seats.
9. **Four-player individual mode** (`partners: false`): four sides, each scoring alone.
10. **One card at a time, starting after the dealer**, for every deal (instead of blocks of four). The order
    does not change the probability of any hand.
11. **Per-hand pişti counts.** `pistis` and `capturedCounts` in the view are for the current hand; points
    accumulate in `scores`. `lastCapture` describes the most recent play only (null if it did not capture), and
    may still describe the final play of the previous hand at the start of the next one.
12. **Remainder fallback.** If no capture happened in a hand (impossible, see Termination), the remainder would go
    to the dealer's side.

## Known limitations

- No turn timer (platform-wide); idle players are handled by the room idle rules.
- No spectator UI yet; `projectForSpectator` returns the public view.
