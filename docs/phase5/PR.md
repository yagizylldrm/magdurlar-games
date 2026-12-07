# Phase 5: gameplay UX, open registration, abandoned-room cleanup

## Gameplay

- One status line per game says what to do now, including sending, lost connection, absent player and game over.
- Tavla turns can be undone or reset until "Turu bitir".
- Batak bids, passes and trump are selected, then confirmed. Dama draw offers are confirmed.
- Chess and Dama: optional move confirmation (off by default).
- Okey and 101: local undo for rack order and unsent groups. Draws, discards and openings stay final.
- Pişti: capture messages and a visible cancel for a selected card.

## Tavla protocol and persistence

- New actions `undo`, `reset`, `confirm`. A turn is a server-side draft until confirmed; mandatory moves and dice use are enforced.
- The draft is stored inside the existing game state JSON. Games saved by Phase 4 load unchanged.
- Rolling back needs `tavla-confirm-pending.ts` (see below).

## Registration and rooms

- Invitation codes are removed. Registration is public, limited to 5 per client IP per 10 minutes.
- A disconnected player keeps the seat for five minutes; then the seat is freed, or the running game is aborted. Cleanup can lag the deadline by about 5 s, and a player who returns first keeps the seat.

## Deployment

- **No database migration.**
- `.env`: `REGISTRATION_MODE=open`, `ROOM_RECONNECT_GRACE_SEC=300`, delete `REGISTRATION_INVITE_CODE`.
- Deploy web and API together. Open tabs must reload.
- Upgrade and rollback steps: `docs/DEPLOYMENT.md`, "Phase 5: upgrade and rollback". Before rolling back, stop the API and run the Tavla script **with the Phase 5 image**: it commits completed turns and keeps the steps of partial ones as final.

## Verification

- Unit 591, integration 137, Chromium E2E 65 (no retries), Firefox + WebKit subset 28, typecheck, lint, build, engine-leak, Docker smoke.
- Local upgrade and rollback rehearsal passed (`docs/reviews/phase5e.md`).

## Known limitations

- Not tested on physical phones, with a screen reader, or for sound and vibration.
- Public registration has only the per-IP limit (no captcha or global cap).
- A closure notice can be replaced by a stale reconnect reply (narrow race, as before).
- Keyboard focus is not restored after a disconnect when the game has not moved on (as before).
- No takeback requests; opening in 101 has no separate confirmation.
- The main web chunk is about 559 kB (as before).
