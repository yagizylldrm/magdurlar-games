# Phase 5B plan: shared status, confirmations and local undo (web only)

No protocol, server or engine change. Scope as approved; takeback requests are out.

## Shared

- `games/common/status.ts` (pure): `overlayStatus` with priority finished > offline > sending > confirm > active player offline > turn completed > game message.
- `games/common/game-status.tsx`: one persistent live region per board; `TurnIndicator` keeps its exact text with `announce={false}`.
- `useConfirmedEvents`: events of the current clean +1 transition only, so a reconnect or reload replays nothing.
- `BoardProps.sending` / `connected` separate "in flight" from "offline".
- Tavla keeps `tavlaStatus()` word for word; shared overlays go in a separate detail line.
- Fix: the Batak `bid` event tested a phase that does not exist (`auction`).

## Per game

- Batak: bid, pass and trump are toggles with "Onayla" / "Vazgeç"; the choice is revalidated at render and dropped on version, session or connection change.
- Chess, Dama: `confirmMoves` preference (default off), provisional preview with "Gönder" / "Vazgeç", cleared on version, session, connection or preference change; Dama draw offers confirm.
- Okey, 101: `okey/layout.ts` bounded (20) undo of local layout only, reconciled against the rack, scoped to session and hand.
- Pişti: visible cancel next to the phone confirm; capture text in the status line, announced once.

## Commits

Shared foundation; status per game group; Batak confirm; Okey undo; move confirmation; E2E; docs.
