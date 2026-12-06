# UI-4P0 Codex review (high, read-only, one round)

Scope: room metadata contract (`teams`, `turnOrder`) and the shared gameplay foundations. Target `35e9812`.

| # | Severity | Finding | Verification | Resolution |
| - | -------- | ------- | ------------ | ---------- |
| 1 | High | `GameResult` sorted every game's scores high to low, so a 101 Okey winner (lowest penalty total wins, `okey101.ts` `Math.min`) was listed fourth with a "kazanan" label; team games could list the winning team's members apart. | Reproduced: `rankScores({0:199,1:202,2:104,3:16},[3])` ranked seat 3 fourth. | Fixed: winners (server `winnerSeats`) are listed first, then best score with the direction per game (`lowerWins` for `okey-101`), no rank numbers for team games. Unit tests cover all three cases. |

No other critical or high findings. Reviewer verified (by running code) that `teamPlan` agrees with `buildSeats` for a full table of every production game and for seven edge cases (seat gaps, partners with two seated, invalid config, games without teams). The reviewer's sandbox could not reach Postgres/Redis/Docker, so integration and e2e results are ours (see HANDOFF).
