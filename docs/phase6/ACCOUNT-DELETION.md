# Account deletion

`POST /api/me/delete` with `{ password, confirmation }`, where `confirmation` is the username. The dialog first shows the effects, including what happens to the table the user sits at (`GET /api/me/deletion-preview`). The preview is advisory: the deletion uses the state at the moment it runs.

## What happens

In one database transaction (Phase 6B workflow, `apps/api/src/privacy/account-lifecycle.ts`):

1. The user leaves their seat under the normal leave rules. A running game ends with no winner for everyone, an unconfirmed Tavla draft is discarded with it, and ownership passes on. A table that carries on is renamed "Masa" so the departed owner's text goes.
2. Closed rooms they own lose owner and name.
3. In stored games their id is replaced by a random stand-in, different in every game.
4. A keyed hash of the id goes into the deletion ledger.
5. The user row is deleted, taking credential, sessions and seat with it.

After commit: sockets are ended, other tables and the lobby refresh, the account's rate-limit counters are dropped. Every open table that was showing one of the changed games receives its current view again with the new participant list; no new protocol event was added, and nothing about the deleted account is announced beyond the normal departure.

## Results

| Answer                    | Meaning                                                           |
| ------------------------- | ----------------------------------------------------------------- |
| 200 `deleted`             | The transaction committed. Cookie cleared.                        |
| 409 `DELETION_RESTRICTED` | A legal hold applies somewhere. Nothing deleted. No reason given. |
| 503 `DELETION_FAILED`     | Nothing deleted, retry. Includes a missing or wrong ledger key.   |
| 401 / 400 / 429           | Wrong password or no session / wrong confirmation / limit         |

If the workflow throws, the server asks the database whether the account still exists before answering, so a commit with a lost acknowledgement is reported as deleted. If even that query fails, the message says the outcome could not be confirmed.

There is no partial erasure: it is all or nothing. The session that asked must still be valid when the erasure commits, so a revocation or password change made meanwhile cancels it. ("Nothing deleted" does not mean no row was touched: any signed-in request can refresh the session and activity date.)

Repeated requests are serialized per user; the second finds no account or no session.

**Deployment prerequisite:** without `DELETION_LEDGER_KEY` every deletion answers 503.

## What deletion does not do

- Backups and server logs are not rewritten. A restore brings the account back until the ledger is replayed (MIGRATION-RECOVERY "Restoring a backup").
- It is not anonymisation: game records keep seats, times and results, and other players may know who sat there.
- Names other people saw, screenshots and their own memory are outside the system. A device keeps its local gameplay preferences.

## Legal holds: unchanged, conservative

A hold protects the whole record it touches (E6-6). Erasure of account A is refused when any of these is unreleased:

1. a `USER` hold on A;
2. a `USER` hold on anyone who shares a stored game with A;
3. a `GAME_SESSION` hold on a game A played;
4. a `ROOM` hold on a room A owns, sits in or played in;
5. a `USER` hold on the owner of such a room.

The refusal states no reason and names nobody, but it is observable: a user whose deletion is refused can infer that some restriction exists, possibly on a shared record. Avoiding that needs the narrower rule below.

Session rows of a held account are preserved when the user ends them. Rows of an expired session that Better Auth looks up again are still removed by it, as before this phase.

Cases 2 and 5 block people who are not the subject of the hold. A narrower rule would delete A's account while keeping the held record unchanged (with A's id inside it) under restricted access. That is not implemented, because nobody has decided that a hold covers only its subject, how restricted access would work, or when the leftover id would be removed.

**For counsel:** (a) may A's account be erased while a game A shares with a held person is kept intact; (b) if so, must A's id stay in that record or be replaced; (c) what must A be told, and within what period; (d) who may place and lift holds.

Until answered, the user is told only that the account cannot be deleted automatically and to write to the privacy contact. The operator handles such a request manually and within the statutory period that counsel confirms.
