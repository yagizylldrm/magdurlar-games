# Phase 6B — Migration and recovery

> **Updated in 6F.1.** The restore procedure below ("Restoring a backup") is superseded by `BACKUP-RUNBOOK.md` and its scripts (`infrastructure/backup/restore.sh`): the manual steps are kept as the underlying order of operations. The Phase 5 upgrade and rollback steps are unchanged and were rehearsed again with Docker (below).

**Rehearsed locally only. Nothing here has been run against production.**

## Upgrade from Phase 5 (`dd47a9c`)

1. Back up and verify the dump can be restored; keep a copy of `.env`:

   ```bash
   (umask 077 && tmp=$(mktemp backup-phase5.XXXXXX) && docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$tmp" && test -s "$tmp" && mv "$tmp" backup-phase5.dump)
   ```

   The dump is unencrypted and holds everything; encrypt it before it leaves the host.

2. In `.env`: keep `REGISTRATION_MODE=closed`, `RETENTION_MODE=dry-run`; set `DELETION_LEDGER_KEY` (`openssl rand -hex 32`) and keep a copy apart from the database backups.
3. Check out the release and run `docker compose up -d --build`. The `migrate` service applies the migration before the API starts.
4. Check `docker compose ps`, sign in with an existing account, and read the first `retention run` log line.

Behaviour changes for an unedited `.env`: registration is closed in production unless `COMPLIANCE_LAUNCH_APPROVED=true`, and a leftover `REGISTRATION_MODE=invite` now means closed.

The migration runs in one transaction and takes short exclusive locks; `lock_timeout` is 10 s. If a lock times out, nothing is applied, but Prisma records a failed migration and reports "current transaction is aborted". Stop the API, then:

```bash
docker compose run --rm --no-deps migrate bun run --cwd packages/database prisma migrate resolve --rolled-back 20261208120000_privacy_lifecycle
```

and start the stack again. Prisma refuses it (`P3012`) for a migration that is not in a failed state. The failure and recovery were rehearsed outside Docker; this compose form of the command was not. Index builds and constraint checks add time on a large database; the rehearsal data was small.

## Rollback

**The migration has no down script, and the database is not changed back.** Roll back the code only:

1. `docker compose stop api`
2. Restore the saved `.env`. **Set `REGISTRATION_MODE=closed` again if registration was frozen**; Phase 5 ignores `COMPLIANCE_LAUNCH_APPROVED`.
3. Check out `dd47a9c`, `docker compose up -d --build`.

Phase 5 runs on the migrated schema (its `migrate` step reports nothing to apply). Under Phase 5 new activity does not update `lastActiveAt`, so after returning to Phase 6 treat inactivity counts as understated activity and do not act on them. Rows already removed or detached by retention or erasure come back only from a backup.

Restoring `backup-phase5.dump` also rolls the schema back, and loses everything written since.

## Restoring a backup

A restore brings back deleted accounts, signed-out sessions and an older ledger, and drops legal holds placed after the backup.

1. Stop the API (`docker compose stop api`), so no deletion can happen after the next step. Then, before touching the live database, export the ledger; it holds the deletion hashes **and every legal hold** (user ids and case references, so protect it like a dump). Also export it after each backup and after placing or lifting a hold, and keep it with them, so a lost database does not lose it. Write to a new file first so a failed export cannot destroy the last good one:

   ```bash
   (umask 077 && tmp=$(mktemp ledger.XXXXXX) && docker compose run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts export > "$tmp" && test -s "$tmp" && mv "$tmp" ledger.json)
   ```

2. Restore the dump into an empty database. Run the `migrate` service if the dump is older than the schema.
3. Expire every restored session, so a sign-out made after the backup still holds (everybody signs in again; no row is removed, so holds are unaffected):

   ```bash
   docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -c "UPDATE session SET \"expiresAt\" = now() AT TIME ZONE '"'"'utc'"'"'"'
   ```

4. Replay with the same `DELETION_LEDGER_KEY`. A different key is refused, by export and erasure too once the ledger has entries; do not rotate it while any backup or ledger made with it exists. The file is passed on standard input, so it can stay readable by you alone:

   ```bash
   docker compose run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts replay - < ledger.json
   ```

5. Do not place or lift holds between the export and the replay. Replay puts the holds back before erasing anything, and never re-imposes one lifted since. Exit status 3 means held accounts came back and were not erased: decide about them before opening the site. Then start the API.

A deletion or a hold made after the last ledger export is lost with the database. If the database was lost rather than rolled back, check the holds against the written case register before replaying, and keep the site closed until that is done. Data that retention had removed returns too, and is removed again only if those policies are enabled for execution; check with a dry run until their counts are zero. Passwords changed after the backup revert.

The compose forms of these commands were not rehearsed; the ledger program and the session expiry were, outside Docker.

## Rehearsal (2026-12-08)

Source: a database written by the Phase 5 code with one running and one finished or aborted game of each of the eight types (a Tavla turn with one unconfirmed step), 49 users and sessions, 17 rooms, 46 seats, 16 games, 1225 events.

| Check                                                             | Result                                                                                                                                             |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pg_dump` → `pg_restore` → `migrate deploy`                       | Applied; row counts and content hashes of all eight original tables identical (ignoring the new column)                                            |
| Schema drift after migration                                      | `prisma migrate diff`: none; second deploy: nothing pending                                                                                        |
| `lastActiveAt` backfill                                           | All 49 accounts at the migration time                                                                                                              |
| Phase 6 on migrated data                                          | 24 seats of the 8 running games: session valid, projection equal to Phase 5's; Tavla step undone and replayed; sign-in works, registration refused |
| Phase 5 code on migrated data                                     | Same 24 seats pass                                                                                                                                 |
| Erase 3 accounts, restore the pre-erasure dump, replay the ledger | 3 deleted again; no deleted id left in rooms, seats, games or events in either database                                                            |
| Retention executed on a copy                                      | 1 empty room deleted, 1221 events of 9 ended games deleted, 7 running games untouched; then 9 closed rooms scrubbed, 16 games kept                 |
| Phase 5 code with ownerless closed rooms                          | Reads them, creates and leaves rooms, 22 seats pass                                                                                                |
| Lock timeout during the migration                                 | Nothing applied (foreign keys intact); after `migrate resolve --rolled-back` the retry succeeds                                                    |
| Replay with a wrong key; then the right key                       | Refused with nothing changed; then the account removed                                                                                             |
| All sessions expired after a restore                              | Old cookies get 401                                                                                                                                |

The upgrade, Phase 6 and Phase 5 rows were repeated with the final migration file.

## Rehearsal of the documented upgrade with Docker (2026-12-09, 6F.1)

`infrastructure/scripts/upgrade-rehearsal.sh`: builds the Phase 5 commit (`dd47a9c`) in a temporary git worktree, creates three accounts with it, runs the documented `pg_dump`, brings the **same compose project and volumes** up on the current checkout, then rolls the code back to Phase 5. Isolated project, subnets and port; removed afterwards.

| Check                                                                              | Result |
| ---------------------------------------------------------------------------------- | ------ |
| Accounts created and session valid on Phase 5                                      | pass   |
| Documented dump readable                                                           | pass   |
| `migrate` service on the existing volume                                           | exit 0 |
| Phase 5 session valid after upgrade; sign-in works                                 | pass   |
| `lastActiveAt` backfilled for all accounts                                         | pass   |
| Ledger status clean, ready endpoint 200                                            | pass   |
| Rollback: Phase 5 code accepts the old session and signs in on the migrated schema | pass   |

Limits: three accounts and no games; this compose form of the failed-migration command (`migrate resolve`) was still **not** run in Docker; no production data and no timing at production size.
