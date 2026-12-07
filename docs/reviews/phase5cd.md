# Codex review — Phase 5C + 5D

Model gpt-6.2-sol, effort high, read-only. Range `49df2d3..e8ad2be`. No critical or high findings, none in registration or the deployment notes.

| #   | Finding (medium)                                                     | Outcome                                                                                                                                                                     |
| --- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Idle cleanup could end a game before the reconnect deadline          | Fixed: the idle backstop waits for every member's grace                                                                                                                     |
| 2   | Reconnecting after the deadline but before the sweep keeps the seat  | Declined, and accepted by the product owner: slack is at most one sweep (about 5 s), and a game is not aborted after its player is back. Documented in ARCHITECTURE and D17 |
| 3   | Lobby open in another tab kept its controls disabled after a closure | Fixed: the lobby handles `room:closed`                                                                                                                                      |
| 4   | Web guessed "timeout" for a seat lost while the room stayed open     | Fixed: `room:closure` confirms it from the persisted aborted session                                                                                                        |
| 5   | An older push with the same room version could reset the countdown   | Fixed: equal versions are ordered by `serverNow`                                                                                                                            |
| 6   | A developer `.env` could override the E2E grace                      | Fixed: added to the isolated Compose unset list                                                                                                                             |

The fixes were not re-reviewed by Codex. After them: lint (tracked files), typecheck, unit 574/0, integration 137/0, build + engine-leak, E2E 55/55, smoke passed.
