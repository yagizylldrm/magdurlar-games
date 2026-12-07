# Review · UI-4 integration

Scope: the three track merges plus the integration commits (`359eca1..ea4a524`). Reviewer: Codex (gpt-6.2-sol, high, read-only), one round. Sandbox could not reach Docker or the temp directory, so integration, e2e and smoke results are ours.

| #   | Severity | Finding                                                                                                        | Verification                                      | Resolution                                                                                                                                                                      |
| --- | -------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | High     | Chess and Draughts boards capped at `100svh - 18rem`: on a phone held sideways the board was about 100 px wide | Confirmed in the 844×390 capture (board ≈ 100 px) | `short-land` layout (board takes the height, plates and controls beside it) for Satranç and Dama; Tavla got the same (3c5c31b, b4842bd). Captures show 300 px boards at 844×390 |
| 2   | High     | On phones a second tap on the selected card played it, so a double tap bypassed the confirm button             | Confirmed in `HandFan.click`                      | A second tap now deselects; only the confirm button plays, and only while the card is legal and actions are enabled (3c5c31b). New spec `e2e/cards-touch.e2e.ts`                |

No other critical or high findings. No API, engine or scoring change in the milestone. No follow-up round was run.
