# Codex review — Phase 5B (and the unreviewed 5C/5D fixes)

Model gpt-6.2-sol, effort high, read-only. Range `b2b8407..6f9a04c` plus `76819c0`. No critical or high findings; `room:closure` scoping and hidden information were checked with nothing found.

| #   | Finding (medium)                                                                     | Fix in `2ff5f99`                                                                                                  |
| --- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 1   | Controls re-enabled on the ack, before the broadcast; similar window after reconnect | Disabled until the projection reaches the acknowledged version, and until the game is re-read on a new connection |
| 2   | Okey undo could restore a group whose tile had left and later returned               | History, groups and order are pruned when a tile leaves                                                           |
| 3   | An aborted board still said it was your turn                                         | A non-active session always reads "Oyun bitti"                                                                    |
| 4   | (5D fix) A tab that never saw the game start offered to sit at a timed-out table     | `room:closure` is asked for any room the page held a seat in                                                      |
| 5   | Captures could be announced again after cancel or reconnect                          | Captures are reported for the live step only; status lines are announced individually                             |
| 6   | Keyboard focus dropped when cancelling a preview                                     | Focus returns to the origin (also Batak, hand, draw and selection cancels)                                        |

Part of finding 2 asked to clear the Okey arrangement on every version. Not done: arranging while others play is intended; D18 wording was corrected instead. The fixes were not re-reviewed.

Verified on `2ff5f99`: lint (tracked files), typecheck, unit 591/0, integration 137/0, build + engine-leak (33 files), E2E 59/59, smoke.
