# Backup, restore and deletion-ledger runbook

Engineering procedure for the Docker Compose deployment (`/srv/magdurlar-games`, project `magdurlar`). **Rehearsed
only on isolated stacks built from this repository; nothing was run on Nitro or against production.** Not legal
advice and not a compliance certification.

## 1. The problem this design solves

A backup contains accounts that may have been deleted since. Restoring it would bring them back, silently, together
with deleted sessions and without legal holds placed later. The deletion record must therefore exist **outside** the
database it protects, newer than any backup, and the restore must refuse to go public until it has been applied.

## 2. Parts

| Part                 | Where                                                            | What it holds                                                                                                        | Written                                                                                                            |
| -------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Database             | `pgdata` volume                                                  | everything, including the in-database ledger (`account_deletion`) and holds (`legal_hold`)                           | continuously                                                                                                       |
| **Deletion journal** | `ledgerdata` volume, `/var/lib/magdurlar/ledger/deletions.jsonl` | one authenticated line per deletion (an HMAC of the user id, never the id) and an hourly heartbeat                   | by the API after each erasure commits; completed at every start from the database ledger                           |
| **Restore marker**   | same volume, `RESTORE_PENDING`                                   | that a restore is unreconciled                                                                                       | by the restore script before the database is touched; removed only by a completed reconcile                        |
| **Ledger snapshot**  | file                                                             | all deletion hashes **and every legal hold** (user ids, case references: protect like a dump), a MAC, an export time | by `ledger-snapshot.sh` (every 15 min) and `backup.sh`                                                             |
| **Backup**           | `BACKUP_DIR/backup-<UTC>/`                                       | `database.dump` (custom format), `ledger.json`, `ledger-journal.jsonl`, `SHA256SUMS`, `manifest.json`                | by `backup.sh`                                                                                                     |
| Secrets              | `.env`                                                           | **not in backups** (SECRET-MANAGEMENT.md)                                                                            | by the owner                                                                                                       |
| Redis                | `redisdata`                                                      | rate-limit counters only                                                                                             | **not backed up**: they expire by themselves; losing them resets limits, nothing else (sessions are in PostgreSQL) |

Ledger files and the journal are authenticated with a key derived from `DELETION_LEDGER_KEY`: an edited, truncated,
foreign or wrong-key file is refused, not trusted. The key itself must **not** travel with them.

## 3. Taking backups

```fish
# one-time: an owner-only directory outside the repository
mkdir -p /srv/backups/magdurlar; chmod 700 /srv/backups/magdurlar
set -x BACKUP_DIR /srv/backups/magdurlar
cd /srv/magdurlar-games
infrastructure/backup/backup.sh                     # dump, then ledger + journal, checksums, manifest, archive check
infrastructure/backup/verify-backup.sh (ls -1d $BACKUP_DIR/backup-* | sort | tail -1)
infrastructure/backup/ledger-snapshot.sh            # small and frequent; also after placing or lifting a hold
```

`backup.sh` properties: one `pg_dump -Fc` (a single consistent snapshot); the ledger snapshot and journal are taken
**after** the dump so every deletion the dump still contains is listed; owner-only permissions and a temporary
directory that is renamed into place only when complete; a lock directory prevents overlapping runs (exit 75); it
checks free space first; any failing step removes only its own temporary directory, writes `status.json` with the
failing step and exits non-zero; nothing is ever pruned; a rerun is always safe. It prints a summary without secrets.
The manifest records release commit, schema revision, PostgreSQL version, failed-migration count, file hashes and
`restoreTested: false`.

**Archive readable ≠ restore works.** `pg_restore --list` proves the dump can be read, nothing more. Only
`rehearse-restore.sh` proves a restore, and only in a throwaway database.

## 4. Recovery point and what a restore refuses

| Loss                                                    | What survives                                                           | Recovery point                                                                                                                                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database damaged, host and volumes fine                 | live database ledger and journal, read before replacing                 | no deletion lost                                                                                                                                                                                           |
| Database and journal lost, host fine or rebuilt         | newest ledger snapshot and journal copies you kept **off the database** | up to the age of the newest off-host copy (15 minutes if the timer runs and is copied)                                                                                                                     |
| Everything on the host lost, only the daily backup copy | that backup's own ledger and journal                                    | **deletions since that backup are lost** and those accounts come back; the restore refuses unless you pass `--accept-stale`, and the owner must then redo deletions from the data-subject request register |

The restore **refuses** (exit 4, nothing changed) when: the backup fails verification; there is no ledger source newer
than the backup (without `--accept-stale`); a file does not verify (wrong or lost key, edited, truncated, wrong
version); the newest source is older than `--max-age-hours` (default 72) or ends before `--covers-until` (give the
time of the failure when you know it); the journal has lines that do not verify (override
`--accept-journal-damage` only knowingly). It **stays closed** (the API answers 503) while: the marker exists; held
accounts came back un-erased (exit 3) until `--acknowledge-held` (after which accounts under an active hold no longer keep it closed); an account the journal lists as deleted and that is not under hold exists in the database, whether or not the procedure was followed; **the journal has a line that does not verify** (`journal_damaged`).

## 5. Restoring

Rehearse first, with the same inputs:

```fish
infrastructure/backup/rehearse-restore.sh $BACKUP_DIR/backup-20261210T023000Z \
    --ledger $BACKUP_DIR/ledger/ledger-latest.json --journal $BACKUP_DIR/ledger/journal-latest.jsonl
```

Then, for the real restore (destructive: the live database is dropped; a safety dump is taken first when readable):

```fish
infrastructure/backup/restore.sh $BACKUP_DIR/backup-20261210T023000Z --confirm-replace-database \
    --ledger $BACKUP_DIR/ledger/ledger-latest.json --journal $BACKUP_DIR/ledger/journal-latest.jsonl \
    --covers-until 2026-12-10T09:15:00Z
```

Order inside the script: verify the backup → read the live ledger (if the database still answers) → check sources →
stop the API → safety copy → write the restore marker → drop and restore the database → apply newer migrations →
expire **every** restored session → reconcile oldest source first (each run only adds) → lift the marker only after
a clean last run. It never starts the API. Afterwards:

```fish
docker compose run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts status   # resurrected must be 0
docker compose up -d api
```

Exit 3 means held accounts came back: they were **not** erased. Decide (counsel question on hold scope), then rerun
`ledger-cli.ts reconcile - --acknowledge-held < ledger.json`. Legal holds restored from the ledger keep their ids and
release state; replay never re-imposes a hold lifted since.

### Damaged journal

Each journal line signs the one before it, so a removed, reordered, edited or foreign line is detected, and the API stays closed (`ready` answers 503 `journal_damaged`). A cut-off last line (a crash while writing) is not damage: it is removed before the next append. To go on, decide what happened (INCIDENT-RESPONSE), then:

```fish
docker compose run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts quarantine-journal
```

This renames the damaged file to `deletions.jsonl.damaged-<time>` (kept as evidence, never deleted) and starts a new journal from the lines that verified; the next start copies the database ledger in. A deletion that existed only in the removed lines is **lost from the journal**: take the off-host copies and the request register into account before relying on it. The restore script refuses (exit 4) a journal with unverifiable lines unless `--accept-journal-damage` is passed knowingly.

### Retrying an interrupted restore

If a restore was interrupted after the database was replaced, the marker is still set. A retry does **not** export the current (partly reconciled) database as a ledger source; give the same `--ledger`/`--journal` again. Legal holds from every source are restored first, then deletions run, so an account under a newer hold is never erased by an older source.

### Incomplete or concurrent situations

- _Backup interrupted_: nothing is added, `status.json` says which step; temporary directories older than a day are
  removed by the next run. Run again.
- _Deletion during a backup_: the dump may contain the account, the later ledger snapshot lists the deletion;
  restoring and replaying removes it. A hold placed during the backup is in the snapshot too.
- _Deletion after the newest backup and snapshot_: in the journal (and the live database); covered while either
  survives.
- _Restore interrupted_: the marker was written first, so the API stays closed; rerun the script.
- _Replay twice_: idempotent (tested).

### Lost or changed `DELETION_LEDGER_KEY`

Ledger entries are HMACs: without the key they can neither be verified nor matched to accounts. The API refuses to
delete accounts or export with a different key once entries exist, and every file made with another key is refused.
If the key is lost: (1) automatic reconciliation is impossible; (2) restore only with the site closed, then delete
again every account listed in the data-subject request register by hand; (3) afterwards the old ledger rows are
unusable evidence only. Starting a new key epoch means emptying `account_deletion` by SQL, which is a decision for
the owner with counsel, not a routine step; this was **not** automated or rehearsed. Prevention: keep the key in
two places apart from backups (SECRET-MANAGEMENT.md) and never rotate it while any backup or ledger made with it
exists.

## 6. Scheduling (examples, not installed)

`infrastructure/systemd/` has services and timers for the backup (daily), ledger snapshot (every 15 minutes) and
status check (every 5 minutes). See its README. Install and enable them yourself.

## 7. Offsite copies and Kopia

Facts: Nitro already runs Kopia to Cloudflare R2; whether this application is in those snapshots is **unverified**
(OPERATOR-CHECKLIST has the read-only commands). Do not assume the existing policy fits.

Proposal, to decide with the owner:

- Make `BACKUP_DIR` a path Kopia snapshots, as **its own snapshot source** with its own policy, not folded into a
  host-wide policy. Suggested starting point (verify against storage cost and the legal questions): daily source
  with keep-latest 14, daily 30, monthly 6; **no annual snapshots** of personal data until a retention decision exists.
- The ledger directory (`BACKUP_DIR/ledger`) snapshotted **more often** than the database (every 15–30 minutes), also
  as its own source. It is the part that must be newer than the dump.
- Backups are personal data. Everything that stays in a snapshot keeps deleted accounts for as long as the
  snapshot lives: **do not claim that deleted data is erased from backups**; the privacy texts say backups are kept
  for a limited period, which needs a number (legal question).
- R2 is a transfer abroad (DATA-FLOWS T3). Kopia encrypts client-side; the repository password must not live on
  the host in the clear or next to `.env`.
- Do not store `DELETION_LEDGER_KEY` or `.env` in the same snapshot source. A snapshot with ledger files and the key
  together defeats the authentication.
- Test a Kopia restore of one backup into a scratch directory, then run `verify-backup.sh` on it.

Nothing here modifies Kopia, R2 or Cloudflare.
