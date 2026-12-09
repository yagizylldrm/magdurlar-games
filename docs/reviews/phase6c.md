# Phase 6C review: account and privacy center

Branch `feat/phase6-privacy-compliance`, starting at `0dce671`; production base `dd47a9c`. Nothing was pushed, merged or deployed. This is an engineering review, not a GDPR or KVKK certification.

## Scope

Account area (account details, username, password, sessions), self-service JSON export, account deletion, data request page, and the unreviewed final Phase 6B fixes.

## Verification

Run on the final code, isolated local PostgreSQL and Redis:

| Check                                  | Result                         |
| -------------------------------------- | ------------------------------ |
| Unit                                   | 604 passed, 0 failed           |
| Integration                            | 234 passed, 0 failed           |
| Typecheck, lint (including Markdown)   | passed                         |
| Production build and engine-leak check | passed                         |
| Chromium end-to-end, retries disabled  | 70 passed                      |
| Firefox and WebKit privacy tests       | 9 passed, 1 failed (see below) |
| Docker smoke                           | passed                         |
| `git diff --check dd47a9c..HEAD`       | clean                          |

**Firefox failure.** The phone layout test crashes the Playwright Firefox page during the axe accessibility scan. The same crash happens in the older `a11y.e2e.ts` on the lobby and Tavla pages, which this phase did not change. With the scan removed, the phone layout test passed in Firefox. The test was left unchanged. The accessibility scan of the account area therefore passed in Chromium and WebKit only.

**One unexplained Chromium failure.** In one earlier full run, the Pişti 390×520 test timed out waiting for the lobby's create button. It passed alone and in the final full run. The cause was not found.

## Upgrade and restore rehearsal

A Phase 5 (`dd47a9c`) database was seeded with 16 games (active and ended, all eight games) and upgraded. Ten accounts were exported and deleted through the API; other players' history and state stayed intact. The pre-upgrade dump was then restored, upgraded and reconciled from the deletion ledger: 10 listed, 10 deleted, 0 held; a second replay deleted nothing.

The rehearsal ran before the ledger file gained legal holds (version 2). Hold restore is covered by an integration test, not by a repeated rehearsal.

## Independent review (Codex High, read only, static)

**Round 1: 13 findings.**

| Finding                                                           | Severity | Disposition                 |
| ----------------------------------------------------------------- | -------- | --------------------------- |
| Restore could drop legal holds; export ran before the API stopped | High     | Fixed                       |
| A revoked session could still finish deletion or export           | High     | Fixed                       |
| Sign-in could race a password change (inherited)                  | High     | Fixed                       |
| Revocation deleted session records under hold                     | High     | Fixed                       |
| Deletion refusal reveals that something blocks it                 | Medium   | Not changed; needs counsel  |
| Revocation could race session rotation                            | Medium   | Fixed                       |
| Session sweep could end the socket before rotation                | Medium   | Fixed                       |
| Two ledger keys could be accepted concurrently                    | Medium   | Fixed                       |
| A stolen cookie could lock the owner out of password change       | Medium   | Fixed                       |
| Unbounded export lists                                            | Medium   | Fixed                       |
| Late game sync could restore an erased identifier                 | Low      | Fixed                       |
| A pre-final 6B migration lacks the ledger key check               | Low      | Not changed; never deployed |
| "Nothing changed" wording on failed deletion                      | Low      | Fixed                       |

**Rounds 2 to 4** re-reviewed the fixes. Round 2 found seven further problems (rename and sign-in race, held rows deleted on password change, old cookie surviving on a held account, stuck rotation, two deadlocks, replay reopening a lifted hold). Round 3 found that several were incomplete, mainly because a failure between the password write and session revocation could leave an old cookie valid. Password change now ends sessions and stores the new hash in one transaction. Round 4 confirmed that, the lock order, the held-row cleanup and the buffered game push, and compared the direct hash write with Better Auth 1.7.29.

Round 4 also reported a socket staying offline after a slow password change, a late callback reopening a socket after leaving the signed-in area, and expired sessions on a held account keeping their socket until the sweep. These were fixed afterwards and **not independently re-reviewed**; the tests above ran on them. A socket can stay subscribed for up to 60 seconds if the sign-in that follows a password change stalls.

## Known limitations

- One API instance is assumed: the per-account credential queue lives in the process.
- Better Auth removes a naturally expired session row, held or not, when its cookie is presented.
- A manual hold or erasure made after the last ledger export is lost if the database is lost.
- The password attempt limit is per session; there is no account-wide cap.
- The export has one `complete` flag for all of its lists.
- A legal hold makes deletion refuse, which the requester can observe. Scope is unresolved (counsel).
- A released username can be taken by someone else immediately.
- Game commands sent between a password change and the socket reconnect are refused.
- Production closed registration and delivery to `privacy@magdurlar.dev` have not been verified.
- Deletion in production requires `DELETION_LEDGER_KEY`.
