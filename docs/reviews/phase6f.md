# Phase 6F.1 review and results

Base `783dcec`, branch `feat/phase6-privacy-compliance`. Engineering results only; no production system, the production host, Kopia, R2, Cloudflare or systemd was touched.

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

The re-review of these fixes was run in the closure checkpoint (below). Fix 5 was replaced there: a hold row in the database is not an acknowledgement.

## Remaining and declined

- Holds are not journaled; they travel in the signed snapshot. A hold placed after the last snapshot and lost with the database must come from the case register.
- The journal is only as safe as its off-host copies (frequency is the owner's choice).
- No rotation procedure for `DELETION_LEDGER_KEY` (deliberately not built).
- Better Auth, PostgreSQL and Redis logs not audited line by line.
- `migrate resolve` was not run in Docker; nothing ran on production-sized data or on the production host.
- Not claimed: GDPR or KVKK certification; backups erased on deletion.

## Security closure checkpoint (re-review of the 11 fixes)

One more Codex High read-only pass (`gpt-6.2-sol`, high reasoning, read-only sandbox, no network) over the nine requested areas of `f69e874`. It reported 26 items. Each was checked against the code; the table says what was done.

### Fixed, with regression tests

| Sev    | Finding                                                                                                                                                             | Fix                                                                                                                                                                        | Test                                                      |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| High   | A committed erasure could be acknowledged although the journal write failed (full volume); short writes and a new file's directory entry were not synced            | One retry, then the API closes (`journal_write_failed`, retried every 30 s); writes loop until complete; the directory is synced when the file is created or replaced      | `closure review findings`: write failure closes readiness |
| High   | A restore marker was not synced before the database was dropped                                                                                                     | Marker file and directory synced                                                                                                                                           | (power-loss ordering; reviewed, not simulated)            |
| High   | An interrupted restore could be signed as fresh: the API heartbeat and `ledger-snapshot.sh` wrote new signatures over the half-restored database                    | No heartbeat while the marker exists; `ledger-snapshot.sh` and `backup.sh` refuse                                                                                          | no checkpoint at start with marker                        |
| High   | An active hold row counted as proof of acknowledgement; room/game holds blocked startup even after acknowledgement                                                  | Acknowledgement is recorded in the journal chain (`--acknowledge-held`); the gate counts every listed account that is present and not acknowledged, whatever the hold type | `an active hold row does not reopen…`, `room or game…`    |
| High   | Stale lock takeover could rename a live replacement lock                                                                                                            | Takeover serialised by a second `mkdir` gate and re-checked under it                                                                                                       | `infrastructure/backup/lib.test.ts` (concurrent takeover) |
| Medium | Tail repair dropped an authenticated final line that lacked only its newline                                                                                        | Kept and terminated; only a line that does not verify is cut                                                                                                               | `a last line that lost only its newline…`                 |
| Medium | Quarantine rebuilt the journal one append at a time (a crash left a valid prefix)                                                                                   | Evidence copied, then one atomic swap; acknowledgements carry over                                                                                                         | `quarantine swaps the file in one step…`                  |
| Medium | Heartbeat could claim coverage of an erasure committing during its run                                                                                              | The checkpoint time is taken before the database is read                                                                                                                   | covered by the heartbeat code path (reviewed)             |
| Medium | Journal checkpoints were discarded on import; a supplied source was not required to be newer than the backup; freshness judged only after the database was replaced | `check-sources` pre-flight before replacement (newer than the backup's own ledger, `--covers-until`, age); a supplied journal's heartbeat counts (`--extra-checkpoint`)    | `restore pre-flight (check-sources)`                      |
| Medium | A failed marker probe was treated as "no marker"                                                                                                                    | Probe prints `pending`/`clear`; anything else stops the restore                                                                                                            | `restore_state` (shell)                                   |
| Medium | Maintenance still started the retention scheduler                                                                                                                   | Not started in maintenance                                                                                                                                                 | `retention scheduler does not start`                      |
| Medium | A missing ledger key bypassed an existing marker                                                                                                                    | The marker file alone closes the API                                                                                                                                       | `marker is obeyed even when the key is missing`           |
| Medium | Rejected sign-in requests still created per-username keys                                                                                                           | Source counter first; refused requests create no pair key                                                                                                                  | `requests refused for their address create no…`           |
| Low    | A renamed account's remembered addresses lingered for 30 days                                                                                                       | Dropped when the username changes                                                                                                                                          | `renaming an account drops…`                              |
| Low    | A missing `--covers-until` value silently disabled the check                                                                                                        | Any option without a value is refused                                                                                                                                      | `restore pre-flight (check-sources)`                      |
| Medium | nginx redacted `/oda/` case-sensitively; the web router is case-insensitive                                                                                         | Case-insensitive match                                                                                                                                                     | smoke (`ODA/`, `Oda/`)                                    |
| Low    | PID reuse could block recovery                                                                                                                                      | The lock stores the process start time with the pid                                                                                                                        | `lib.test.ts` (reused pid)                                |

### Declined or accepted, with reasons

| Sev    | Finding                                                                                       | Decision                                                                                                                                                                                                                                                            |
| ------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High   | A journal copy that ends at an earlier checkpoint still authenticates (no expected final MAC) | **Inherent, documented.** A hash chain cannot prove the end without an anchor held elsewhere. Bounded by `--covers-until` and the heartbeat; BACKUP-RUNBOOK now states it as a requirement on off-host copies. Residual risk R-1.                                   |
| Medium | A v1 journal from `17a819d` does not verify                                                   | **Declined.** `17a819d` was never released; production (`dd47a9c`) has no journal. No installation holds a v1 file.                                                                                                                                                 |
| Medium | Old cookies after restore: Better Auth deletes the expired row of a held session on lookup    | **Declined for 6F.1, residual R-2.** Behaviour of the session library for every expired session, not introduced here; a held account's rows can be lost if its old cookie is presented before reconciliation review. Needs a hold-aware session hook (later phase). |
| Medium | A revoked socket's in-flight `room:setReady` can still commit                                 | **Accepted, residual R-3.** One in-flight event of a member who was legitimately in the room when it was admitted; effect is a ready flag. Closing it needs a revocation check inside the room lock.                                                                |
| Medium | The API trusts forwarded addresses from any peer on the Compose networks (`TRUST_PROXY`)      | **Accepted, residual R-4.** Only nginx, PostgreSQL and Redis share those networks and none runs user code; a process that can reach the API directly is already inside the trust boundary. Narrowing needs a fixed nginx address.                                   |
| Low    | Concurrent sign-in timing may reveal whether a username exists                                | **Accepted, residual R-5.** Existing accounts verify through a per-account queue, unknown names do not; needs batches of admitted requests, which the layered limits already bound.                                                                                 |
| Low    | A critical nginx error (full temp filesystem) can still print the request URI                 | **Accepted.** Only `crit` is logged; documented in LOGGING-AND-BACKUPS.                                                                                                                                                                                             |

### Closure results

| Check                                                  | Result                                                                                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (incl. 3 new backup-lock tests)             | 661 pass                                                                                                                                |
| API integration tests (isolated Postgres/Redis)        | 315 pass in the full run; the recovery file was re-run at 29 pass after four `check-sources` tests were added (full suite would be 319) |
| Typecheck, Biome, `git diff --check`                   | clean                                                                                                                                   |
| Chromium E2E, retries off                              | 97 passed, 2 skipped, 0 failed (run after the fixes; only Biome formatting touched product files after the build started)               |
| Docker smoke (adds mixed-case `/ODA/` redaction check) | passed                                                                                                                                  |
| Restore rehearsal (`recovery-rehearsal.sh`, 47 checks) | passed                                                                                                                                  |
| Phase 5 upgrade and rollback (11 checks)               | passed                                                                                                                                  |

Firefox and WebKit were not re-run (no web code changed); the Firefox axe crash is unchanged and accessibility tests remain enabled.

### Residual risks

- **R-1** A valid journal copy can be shorter than the truth; bounded only by heartbeats and `--covers-until`, and by how recent the off-host copy is.
- **R-2** Old cookies can cause Better Auth to delete an expired row of a held session after a restore.
- **R-3** One in-flight room event of a just-revoked socket can still commit.
- **R-4** The API trusts forwarded addresses from peers on the internal Compose networks.
- **R-5** Possible username-existence timing under concurrent admitted sign-ins.
- Power-loss ordering of the marker and heartbeat-coverage fixes are reviewed, not simulated or separately tested. Nothing ran on the production host or production.

## 6F.2 operational compatibility patch

Adapts the operational tooling to the facts reported for the production host (root-only Docker, operator uid 1000 outside `docker`, operator-owned checkout and backup directory). Procedure and assumptions: `docs/phase6/PRODUCTION-INSTALL.md`.

| Area         | Change                                                                                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Units        | Run as root from `/opt/magdurlar-ops/current` (root-owned, versioned, hash-verified); `ExecStartPre=magdurlar-release verify`; sandboxed (`ProtectSystem=strict`, four capabilities); schedules unchanged (02:30 daily, 15 min, 5 min) |
| Install tool | `infrastructure/ops-install/magdurlar-release`: `install` (tarball + SHA-256 + commit, refuses links/devices/unsafe paths), `activate` (atomic, enables nothing), `verify`, `run`, `list`                                              |
| Permissions  | Scripts refuse, as root, a `BACKUP_DIR` that is operator-owned, a symlink or group/other-writable; `BACKUP_GROUP` gives dirs `2750` / files `640`; lock and ops state moved out of the readable tree (`LOCK_DIR`, `STATE_DIR`)         |
| Restore      | `--holds-register FILE` (or explicit `--no-holds-register`) required; register validated before the database is replaced and applied before any account is erased; `ledger-cli.ts check-holds`/`apply-holds`                           |
| Docs         | Restore ordering corrected; off-host journal gap documented as open; Kopia/R2 stays disabled                                                                                                                                           |

Verification: `infrastructure/scripts/permission-rehearsal.sh` (throwaway Debian container, stand-in `docker`, `systemd-analyze verify`), 73 checks including the operator being unable to write the release, units, environment files or backups, nine tamper cases detected by `verify`, output readable by the group and not by others. Not exercised: real systemd execution, real Docker under the capability set, the production host's Linux distribution, the production host.

Results for this patch: unit tests 661 pass (incl. lock tests); API integration tests 321 pass (adds the hold-register tests); typecheck, Biome and `git diff --check` clean; restore rehearsal (`recovery-rehearsal.sh`) passed with 51 checks, now including the refusal without a register statement, a register-only hold applied, and a register hold stopping the erasure of a journal-listed account (exit 3); permission rehearsal passed with 73 checks. Smoke, upgrade rehearsal and E2E were not re-run: the application image behaviour, nginx and web code did not change (API changes are the two new operator CLI commands and `applyHoldRegister`).
