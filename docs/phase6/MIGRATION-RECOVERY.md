# Phase 6B — Migration and recovery

**Rehearsed locally only. Nothing here has been run against production.**

## Upgrade from Phase 5 (`dd47a9c`)

1. Back up and verify the dump can be restored; keep a copy of `.env`:

   ```bash
   docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup-phase5.dump
   ```

2. In `.env`: keep `REGISTRATION_MODE=closed`, `RETENTION_MODE=dry-run`; set `DELETION_LEDGER_KEY` (`openssl rand -hex 32`) and keep a copy apart from the database backups.
3. Check out the release and run `docker compose up -d --build`. The `migrate` service applies the migration before the API starts.
4. Check `docker compose ps`, sign in with an existing account, and read the first `retention run` log line.

Behaviour changes for an unedited `.env`: registration is closed in production unless `COMPLIANCE_LAUNCH_APPROVED=true`, and a leftover `REGISTRATION_MODE=invite` now means closed.

The migration takes short exclusive locks to replace three foreign keys and add a check; `lock_timeout` is 10 s. If it times out, nothing is applied: stop the API and run it again. Prisma then records a failed migration; see Prisma's `migrate resolve --rolled-back` before retrying. This failure path was not rehearsed.

## Rollback

**The migration has no down script, and the database is not changed back.** Roll back the code only:

1. `docker compose stop api`
2. Restore the saved `.env`. **Set `REGISTRATION_MODE=closed` again if registration was frozen**; Phase 5 ignores `COMPLIANCE_LAUNCH_APPROVED`.
3. Check out `dd47a9c`, `docker compose up -d --build`.

Phase 5 runs on the migrated schema (its `migrate` step reports nothing to apply). Under Phase 5 new activity does not update `lastActiveAt`, so after returning to Phase 6 treat inactivity counts as understated activity and do not act on them. Rows already removed or detached by retention or erasure come back only from a backup.

Restoring `backup-phase5.dump` also rolls the schema back, and loses everything written since.

## Restoring a backup

A restore brings deleted accounts back and an older ledger with them.

1. Before touching the live database, export the ledger. Also export it after each backup and keep it with them, so a lost database does not lose it:

   ```bash
   docker compose run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts export > ledger.json
   ```

2. Stop the API. Restore the dump into an empty database. Run the `migrate` service if the dump is older than the schema.
3. Replay with the same `DELETION_LEDGER_KEY`:

   ```bash
   docker compose run --rm --no-deps -T -v "$PWD/ledger.json:/tmp/ledger.json:ro" api bun apps/api/src/privacy/ledger-cli.ts replay /tmp/ledger.json
   ```

4. Check the printed counts (`held` accounts need a decision), then start the API.

A deletion made after the last ledger export is lost with the database. Retention removals are repeated by the next retention run. The compose forms of these two commands were not rehearsed; the programs themselves were, outside Docker.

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
