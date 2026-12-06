# Review brief — Track F: İhaleli ve Eşli Batak

Branch `feat/game-batak`, scope `git diff feat/phase2-integration...HEAD`. Rules and variant decisions: `docs/games/batak.md` (section "Varyant kararları").

## Files

- `games/batak/src/index.ts`, `games/batak/test/**`
- `packages/shared/src/games/batak.ts` (view contract)
- `apps/web/src/games/batak/{board,options}.tsx`
- `apps/api/test/games/batak.int.test.ts`, `e2e/batak.e2e.ts`, `docs/games/batak.md`

## Rules implemented

Auction (engine helpers), trump naming by the winner, follow suit, must beat, must trump / over-trump, trump-lead restriction, trick winner, per-hand contract scoring for both variants, partner pooling in Eşli, random dealer with rotation, 4/8/12 hands.

## Variant decisions to confirm

See the 16 numbered decisions in `docs/games/batak.md`. Notable: under-trumping is allowed when no trump can win (5); trump is "broken" by any trump play in the current hand (6); failed Eşli contract attributes −bid to the bidder seat and 0 to the partner (9); no handOver pause (14).

## Focus areas

1. **Rule correctness:** `playRule`, `trickWinner`, scoring in `scoreHand`, dealer rotation and first bidder.
2. **Hidden information:** only the four hands are hidden; `legalCards` is own-seat only; event payloads never leave the server; the spectator view has no `hand`/`legalCards`/`seat`.
3. **Validation completeness:** strict Zod schemas (actions, config); every action path in `validate` (phase, turn, ownership, legality); Turkish messages reveal nothing hidden.
4. **Purity:** no I/O, clock or global randomness in `games/batak/src`; RNG only from `setup` and `apply`; state is JSON-stable.
5. **Bundle separation:** `apps/web` imports only `@magdurlar/shared/games/batak` and `.../cards`.
6. **Test gaps.**

## Findings and dispositions

_(filled in after the Codex review)_
