# Production readiness

State after Phase 6F.1, based on the repository and isolated rehearsals only. Nothing was deployed, nothing on the production host
was read or changed. This is an engineering assessment, not a compliance certification.

## Gates (registration stays closed unless all are true)

| Gate                                                             | Enforced by                                                                                                  | Verified                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| Legal configuration complete (operator file, documents approved) | `env.ts` fails closed; open registration without it is forced closed                                         | tests (6D, unchanged)                      |
| Draft legal policies cannot open registration                    | `env.ts`                                                                                                     | tests                                      |
| `DELETION_LEDGER_KEY` set in production                          | `env.ts` forces `closed` when missing                                                                        | new test; `ops-status.sh` reports it       |
| `LEDGER_JOURNAL_DIR` set in production                           | listed as a launch warning; the compose file sets it                                                         | env test                                   |
| Restored database is reconciled                                  | API 503 (all but health), no sockets, until `RESTORE_PENDING` is lifted and no journalled account is present | integration tests and the Docker rehearsal |
| Destructive retention                                            | stays off; dry-run only; 6F.1 adds no executor                                                               | tests (6D)                                 |
| Existing users keep privacy controls                             | 6D tests                                                                                                     | unchanged                                  |
| No analytics, tracking, mandatory email, new processor           | nothing added                                                                                                | review                                     |
| Owner-approved legal texts, vendor contracts, L-8 answer         | **not engineering**                                                                                          | open                                       |

## What was demonstrated (isolated Docker stack, test mode)

Backup → delete two accounts, add a hold, snapshot, delete a third → restore after destroying the database and the
journal → the three deleted accounts are removed again, held records stay, other users' history stays, restored
sessions are unusable, replay is idempotent, wrong key / tampered / truncated ledger and a restore with no newer
ledger source are refused, a modified or incomplete backup fails verification, overlapping backups are refused,
registration and login answer 503 while unreconciled and serve again after. Result recorded in `docs/reviews/phase6f.md`.

## Not demonstrated (be honest about these)

- Anything on the production host: Kopia, R2, systemd timers, Cloudflare Tunnel, the Docker daemon defaults, disk sizes.
- A restore of a real production-sized dataset, restore time, and a restore from a Kopia snapshot.
- Off-host copy of ledger snapshots (a script and a runbook exist; the destination is the owner's choice).
- Key loss recovery beyond the documented manual path.
- Phase 5 → current upgrade **on production data**: rehearsed only on a fresh Phase 5 database (see MIGRATION-RECOVERY).

## Monitoring (compatible with an external monitoring agent, no new service)

`infrastructure/backup/ops-status.sh` is read-only and exits 0/1/2. Run from a systemd timer (examples in
`infrastructure/systemd/`; a failed unit appears in `systemctl --failed`, which a systemd-aware monitoring agent can show) or by
hand. It checks: API readiness (also DB/Redis, via the ready endpoint), registration state against what you expect,
api restarts since last run, the migrate job and failed migrations, ledger key, journal authenticity and heartbeat,
restore marker, resurrected accounts, backup and ledger-snapshot freshness, disk use, and optionally the retention dry
run. No new public endpoint was added; the health endpoints are the existing ones, on localhost via nginx.

## Remaining blockers before any launch

**Restricted-deployment blocker (owner decision D-1, 2026-12-09): independent off-host durability and freshness of the deletion journal. Phase 6 is not deployed until it exists** (`RESTRICTED-RELEASE.md` §2). Local snapshots do not meet it.

Engineering: install and enable the timers on the production host and verify the first real backup and off-host copy (6F.2); decide
the ledger-snapshot destination; set the nginx traffic-log handling once L-8 is answered.
Legal and operational: answers to the legal review questions (including L-8, hold scope, backup retention period),
approved documents and operator details, vendor/transfer assessments (R2, Cloudflare), a named person for incidents.
