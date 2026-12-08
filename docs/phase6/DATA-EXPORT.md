# Self-service data export

`POST /api/me/export` with `{ password }` answers with a JSON attachment built in memory for that response. No file is stored and no download link exists. The allowlist is the strict `AccountExportSchema` (`packages/shared/src/privacy.ts`); the builder (`apps/api/src/privacy/export.ts`) selects only the named columns and the response is validated against the schema.

## Contents (version 1)

| Section       | Fields                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------ |
| (top level)   | `version`, `exportedAt`, `complete`, `contact`                                                   |
| `profile`     | `id`, `username`, `displayName`, `createdAt`, `updatedAt`, `lastActiveAt`, `passwordChangedAt`   |
| `currentSeat` | `roomName`, `gameId`, `seat`, `joinedAt`, or `null`                                              |
| `sessions`    | `createdAt`, `updatedAt`, `expiresAt`, `ipAddress`, `userAgent`, `current`                       |
| `ownedRooms`  | `name`, `gameId`, `visibility`, `createdAt`, `closedAt`                                          |
| `games`       | `gameId`, `status`, `startedAt`, `endedAt`, own `seat`, own `outcome` (`won`, `score`, `reason`) |

`passwordChangedAt` is the credential row's last update, not the password. The server records no preferences: gameplay preferences stay in the browser and are not part of the file.

## Never included

Password hashes, session tokens, secrets, game state, game events or their payloads, other players' ids or names, hands, tiles, draws, deck order, game ids that would join records across people, legal holds, the deletion ledger. A room name in `currentSeat` is written by the room's owner and may be another person's text.

## Size and limits

Games are read 1 000 at a time and capped at 20 000; sessions are capped at 500 and owned rooms at 5 000 (newest first). Beyond any cap `complete` is `false` and the screen says how to ask for the rest. The response is built whole in memory, not streamed. 3 exports per account per hour.

## Not the same as a statutory access request

The file is a convenience copy of structured account data. It does not contain: server and proxy logs, backups, Redis rate-limit counters, the user's individual moves (stored together with data that can reveal hidden information), data older than retention has removed, or the explanatory information an access request is entitled to (purposes, recipients, periods). Those go through `privacy@magdurlar.dev` (see DATA-SUBJECT-REQUESTS.md). Counsel must confirm whether own moves have to be provided on request.
