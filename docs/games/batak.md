# İhaleli ve Eşli Batak

Package `games/batak` (`@magdurlar/game-batak`), catalog ids `ihaleli-batak` (individual) and `esli-batak` (partners). Four seats, 52 cards, 13 each. View contract: `packages/shared/src/games/batak.ts`. Board: `apps/web/src/games/batak/`.

## Rules implemented

- **Deal.** 13 cards per seat. The first dealer is random, then rotates to the next seat each hand.
- **Auction.** Starts at the seat after the dealer, in rotation (engine helpers `createAuction`, `validateBid`, `applyBid`). Bids run from the minimum (5 İhaleli, 7 Eşli) up to 13 and must beat the current bid. Passing is final. If everyone else passes, the last seat must bid at least the minimum. A bid of 13 ends the auction at once.
- **Trump.** The highest bidder names the trump suit (`{type:"trump", suit}`) and leads the first trick.
- **Play.** Follow the led suit and beat the highest card of that suit in the trick when able. If void, play a trump, over-trumping when able. Otherwise any card. Trump cannot be led until a trump has been played, unless the hand is all trumps. The highest trump wins the trick, otherwise the highest led-suit card; the winner leads next.
- **Hands.** Config `hands`: 4, 8 (default) or 12. The highest total wins (team total in Eşli); ties share the win.
- **İhaleli scoring.** Bidder: +tricks if tricks ≥ bid, otherwise −bid. Others: +tricks.
- **Eşli scoring.** Partners are seats 0 & 2 against 1 & 3. If the bidding side's combined tricks ≥ bid, each seat scores its own tricks (the side scores its pooled tricks); otherwise the side scores −bid. Defenders score their tricks. `outcome.teamScores` holds the team totals.

Actions: `bid`, `pass`, `trump`, `play`. The player view adds `seat`, `hand` and `legalCards` (server-computed hint; every action is re-validated). The spectator view has none of these. Hidden information is only the four hands.

## Varyant kararları / Variant decisions {#variant-decisions}

1. **Minimum bid 5 (İhaleli) / 7 (Eşli), maximum 13.** Common Turkish club practice; Eşli needs more because two players pool tricks.
2. **Forced bid by the last seat.** When three seats pass without a bid, the fourth must bid at least the minimum (engine rule); no redeal.
3. **The bidder names the trump after winning and leads first.** The trump is hidden until then; the auction is bid-only.
4. **Must-beat (yükseltme) when following suit.** The duty is measured against led-suit cards only. A trump already in the trick does not release a player who holds the led suit (they still must follow, and beat the led-suit cards if able).
5. **Void in the led suit: must trump; must over-trump when a higher trump is possible.** If a trump is in the trick and the player cannot beat it, any trump is allowed (under-trumping is legal); the rule never forces a player to waste a trump they cannot win with beyond "must play a trump".
6. **Trump cannot be led until broken, except with an all-trump hand.** "Broken" means any trump card was played in the current hand, including a void player's forced trump. It resets each hand.
7. **Contract scoring.** Made: +tricks; failed: −bid (the bidder's own tricks are forfeited); defenders +tricks.
8. **No extra penalty for taking zero tricks.**
9. **Eşli partner pooling.** The bid is judged on the pooled tricks of both partners. Per-seat records: when made, each seat records its own tricks; when failed, the bidder records −bid and the partner 0, so the side total equals −bid and `teamTotals` stays correct.
10. **Random first dealer, then rotation.** The first dealer comes from the injected RNG; the dealer then moves one seat per hand (so the bidding order also rotates).
11. **Hands 4 / 8 / 12, default 8.** A fixed number of hands guarantees termination. 4 is the short setting used by tests.
12. **No redeal for weak hands.** Every deal stands.
13. **Ties** at the end share the win (all tied seats, or both partners of a tied team win).
14. **No "hand over" pause.** The next hand is dealt immediately after the 13th trick; the `handOver` phase exists in the contract but is never emitted. The last trick (`lastTrick`) stays visible into the next hand and `handResults` keeps the score of every finished hand.
15. **View extras beyond the spec list:** `minBid`, `teams` and `handResults` (needed by the score table).
16. **Turkish rejection texts.** The engine's English auction errors are translated; play errors name only public information (suit, trump), never the hand.

## Termination

Every hand is 13 tricks after a finite auction (passing is final, the forced last bid ends it, and a bid of 13 ends it); the number of hands is fixed. Random playouts finish under the step cap.

## Tests

- `games/batak/test`: config, auction, trump, every play rule, trick winners, scoring, outcome, projections (key paths and non-interference), 200 seeded playouts per id (4 hands) plus 8/12-hand games.
- `apps/api/test/games/batak.int.test.ts`: private delivery per version, rejections, completion, restart/`game:sync`.
- `e2e/batak.e2e.ts`: four browsers through the auction, trump and a full first trick, per-version hand comparison and traffic leak check.
