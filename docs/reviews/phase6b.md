# Phase 6B review

Codex High (`gpt-6.2-sol`, read-only) on `dd47a9c..bd3532a`, 2026-12-08: 13 findings.

| #     | Severity | Finding                                                                         | Outcome                                                                                                            |
| ----- | -------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1     | High     | Migration statements ran one by one; a timeout could leave foreign keys missing | Fixed: explicit transaction; failure and retry rehearsed                                                           |
| 6     | High     | A hold written during a removal was ignored                                     | Fixed: trigger plus shared advisory lock; test                                                                     |
| 7     | High     | Erasure ignored holds on some data it changes                                   | Fixed: one `heldAccount` rule, also used by the inactivity count; tests                                            |
| 11    | High     | Replay with a wrong key reported success                                        | Fixed: key check in the ledger file, exit 3 for held accounts; test and rehearsal                                  |
| 12    | High     | A restore could revive signed-out sessions                                      | Fixed in the procedure: expire all sessions; rehearsed                                                             |
| 2     | Medium   | History removal could deadlock with erasure                                     | Fixed: games locked in id order, locked ones skipped; test of the skip (the deadlock itself was not reproduced)    |
| 3     | Medium   | A game load overlapping an abort re-cached the runtime                          | Fixed; test                                                                                                        |
| 4     | Medium   | Other players' open screens keep the old id after erasure                       | **Not changed.** Those players already received the id; no new person learns it. Documented; Phase 6C prerequisite |
| 5     | Medium   | A failed notification made a committed erasure throw                            | Fixed: each step isolated; test                                                                                    |
| 9     | Medium   | Recovery commands could expose or truncate files                                | Fixed in the procedure (not rehearsed in compose form)                                                             |
| 8, 13 | Low      | Documented limits and restore behaviour did not match the code                  | Documentation corrected                                                                                            |
| 10    | Low      | `REGISTRATION-FREEZE.md` missing                                                | Written and rehearsed                                                                                              |

## Follow-up on the fixes (`bd3532a..9c9e331`): 7 findings, all fixed

| #   | Severity | Finding                                                                                      | Fix                                                                                          |
| --- | -------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | High     | Under a `repeatable read` database default a run could miss a hold committed while it waited | Batch isolation set explicitly; test with that default                                       |
| 2   | High     | An export made with a wrong key carried that key's check and replayed "successfully"         | Each entry stores its key's fingerprint; erasure, export and replay refuse another key; test |
| 3   | Medium   | A multi-statement hold transaction could deadlock with erasure                               | Operator SQL documented                                                                      |
| 4   | Medium   | The container user might not read a private ledger file                                      | Replay reads standard input                                                                  |
| 5   | Medium   | A failed backup retry could truncate the previous dump                                       | Temporary file, then rename                                                                  |
| 6   | Low      | One busy game could be picked by every history batch                                         | Batches move past it; test                                                                   |
| 7   | Low      | The guide misdescribed `migrate resolve`                                                     | Corrected; `P3012` observed locally                                                          |

Codex agreed with leaving first-round finding 4 to Phase 6C. These last fixes were not sent for a third review.
