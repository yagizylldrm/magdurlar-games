# Room snapshot contract — public team and seat metadata (UI-4P0)

`RoomSnapshot` (`packages/shared/src/room.ts`) gained two fields. They are the only backend change of UI-4P0.

| Field       | Type                 | Meaning                                                                                                                                                                                               |
| ----------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `teams`     | `(number \| null)[]` | Public team of each **room seat** (index = seat, length = `capacity`), exactly as the game would assign teams if it started now. `null` = no team (individual game, or seat not part of a team plan). |
| `turnOrder` | `number[]`           | Room seats of the current members, ascending. The game numbers its own seats 0..n-1 in this order, and turns pass in that order.                                                                      |

## Derivation

- Source of truth is the game definition: `GameLauncher.teamPlan` (`apps/api/src/games/game-service.ts`) parses the stored room config with the game's own `configSchema` and calls the engine's `assignTeams` / `checkSeats`. Nothing is inferred from seat position on the client.
- If the current member count is startable, the plan is for that count, mapped by rank to room seats (this matches `start()`, which compacts seats). Otherwise (for example a team game still waiting for its fourth player) the plan for a full table is shown so partners are visible before the table fills.
- Results: Eşli Batak always `[0,1,0,1]`; İhaleli Batak, Okey, Tavla, Satranç, Dama none; Pişti `[0,1,0,1]` only with 4 players and `partners`; 101 Okey `[0,1,0,1]` only with `pairs`.

## What is not exposed

The room config (`gameConfig`), hands, tiles, seeds, deck order and any game state never enter the snapshot. `RoomListItem` is unchanged. Authorization is unchanged: snapshots are still sent only to room members, and private rooms stay joinable only by code.

## Tests

`apps/api/test/room-teams.int.test.ts` covers every team rule above, seat gaps, capacity changes, the exact key set of the snapshot, and agreement with the real projections of started Eşli Batak, 101 Okey and Pişti games.
