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
