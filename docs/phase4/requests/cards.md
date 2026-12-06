# Track A (cards) — shared-file requests

1. **Drop the room-shell `PlayerStrip` for Pişti, İhaleli Batak and Eşli Batak.** The boards now draw every seat
   (name, turn marker, team mark, dealer, score) themselves. Caveat: the boards' plates use `data-testid="seat-N"` /
   `"seat-panel"`, not the shell's `data-testid="seat"` (`data-user`, `data-online`, `data-ready` come from
   `RoomMemberView`, which boards do not receive). The strip also carries the online/offline dot, so removing it
   needs either a `connected` flag passed to boards or keeping a slim presence row. Left for Integration.
2. **Optional token**: `play-target:disabled` forces `opacity: .45`. Cards outside the viewer's turn must stay fully
   readable, so `PlayingCard` overrides it locally with `!opacity-100`. A `data-readable` escape in the shared utility
   would remove the override.
