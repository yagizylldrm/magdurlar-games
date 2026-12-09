# Phase 6F.1 review and results

Base `783dcec`, branch `feat/phase6-privacy-compliance`. Engineering results only; no production system, Nitro host, Kopia, R2, Cloudflare or systemd was touched.

## Results

| Check                                                                                | Result                                                                                                                         |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Unit tests                                                                           | 658 pass                                                                                                                       |
| API integration tests (isolated Postgres/Redis)                                      | 306 pass, 0 fail                                                                                                               |
| Typecheck, Biome (incl. Markdown), production build, engine-leak, `git diff --check` | clean                                                                                                                          |
| Chromium E2E, retries off                                                            | 97 passed, 2 skipped, 0 failed (run before the Codex fixes; they change no web code)                                           |
| Firefox + WebKit E2E                                                                 | 189 passed, 5 skipped, 4 failed: all four Firefox "Page crashed" inside the axe scan (below). WebKit: no failures, no slowdown |
| Docker smoke (incl. new redaction check)                                             | passed, re-run after the fixes                                                                                                 |
| Restore rehearsal on an isolated stack (`recovery-rehearsal.sh`)                     | passed, re-run after the fixes                                                                                                 |
| Phase 5 → current upgrade and rollback (`upgrade-rehearsal.sh`)                      | passed (11 checks), re-run after the fixes                                                                                     |

Restore rehearsal covered: backup; two deletions and a hold after it; a ledger snapshot; a third deletion after the snapshot; throwaway-database rehearsal; database and journal destroyed; refusal without a newer source; restore from backup plus off-host copies; second restore with the live ledger; deleted accounts removed again, hold and other players' history kept, restored sessions dead, replay idempotent; wrong key, tampered, truncated ledger, malformed option, modified and incomplete backups refused; overlapping backup refused (75); registration and login 503 until reconciled, then served.

## Browser follow-up

- **WebKit slowdown:** no leak found. Static audit of every timer and listener in `apps/web/src` found each paired with a cleanup (two untracked one-shot timeouts only touch guarded state). The earlier slowdown came from reusing the same four pages for many tables; the i18n tests register fresh accounts per test. Fixed in 6F.1: a socket retry bound to its own effect run (`lib/socket.tsx`). WebKit finished its full run in this checkpoint with no failures.
- **Firefox axe crash:** four tests (`a11y` lobby, `a11y` Tavla mid-turn, `legal` pending terms, `privacy` phone layout) failed with `frame.evaluate: Page crashed` inside `AxeBuilder.analyze`, in different tests and without any reported violation: a Firefox content-process crash under axe's whole-page evaluation, not an accessibility finding. Not disabled, not retried; reproducible evidence is the run log and traces in `test-results/` of that run. Open: pin or upgrade the Playwright Firefox build, or run axe per region, in a later phase.
- **Locale lazy loading:** not done. Both dictionaries ship in the single bundle (build output shows one main chunk with a size warning). Splitting the English dictionary would cut the initial download for Turkish users and vice versa, at the cost of a loading step before first paint; worth doing only if the bundle warning becomes a problem. Not measured here.

## Codex High read-only review (one round, 11 findings)

All accepted and fixed, each with a regression test or a rehearsal check:

| #   | Severity   | Finding                                                                                | Fix                                                                                             |
| --- | ---------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | meaningful | One address could push the account counter over its ceiling with refused requests      | Account counter counts only attempts that pass the address limits (test)                        |
| 2   | blocking   | Unverifiable journal lines did not close the API                                       | `journal_damaged` maintenance; `quarantine-journal` (tests)                                     |
| 3   | blocking   | Removing deletion lines kept the journal valid                                         | Hash chain: each line signs the previous MAC (test)                                             |
| 4   | blocking   | Heartbeat could claim completeness after a failed journal write                        | Heartbeat syncs the database ledger first; never over a damaged journal (test)                  |
| 5   | meaningful | Acknowledging held accounts could not reopen the service                               | Accounts under active hold do not count as resurrected (test)                                   |
| 6   | minor      | Malformed `--max-age-hours`/`--covers-until` disabled the check                        | Refused (rehearsal check)                                                                       |
| 7   | blocking   | Restore ignored the backup's own journal                                               | Imported before reconciliation                                                                  |
| 8   | blocking   | Deletions ran before newer holds were restored                                         | `--holds-only` pass over every source first (test)                                              |
| 9   | blocking   | Retrying an interrupted restore exported a half-restored database as the newest source | Skipped while `RESTORE_PENDING` is set                                                          |
| 10  | meaningful | Lock without a pid taken as stale; takeover raced                                      | Never taken without a pid; takeover by atomic rename                                            |
| 11  | meaningful | nginx error log carried full URIs and referrers                                        | `error_log … crit` (trade-off: upstream failures are visible only as 502/504 in the access log) |

A narrow re-review by Codex of these fixes was **not** run; the fixes are covered by tests and the re-run rehearsals above. Treat that as open.

## Remaining and declined

- Holds are not journaled; they travel in the signed snapshot. A hold placed after the last snapshot and lost with the database must come from the case register.
- The journal is only as safe as its off-host copies (frequency is the owner's choice).
- No rotation procedure for `DELETION_LEDGER_KEY` (deliberately not built).
- Better Auth, PostgreSQL and Redis logs not audited line by line.
- `migrate resolve` was not run in Docker; nothing ran on production-sized data or on Nitro.
- Not claimed: GDPR or KVKK certification; backups erased on deletion.
