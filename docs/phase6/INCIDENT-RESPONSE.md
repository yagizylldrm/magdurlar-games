# Incident response runbooks

Engineering steps for a small, privately operated deployment. **Engineering steps are not statutory reporting.**
Whether a breach must be notified to a regulator (KVKK Kurul, a supervisory authority) or to data subjects, and by when,
is for the controller with counsel; this project does not notify anyone and no deadline is asserted here. Write down
the time you became aware: some notification clocks start then.

Commands run from `/srv/magdurlar-games` (fish). `ledger-cli` = `docker compose run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts`.

## Operator duties in every incident

1. **Preserve evidence before fixing.** Copy, do not edit: `docker compose logs --no-log-prefix > /srv/incident-<date>/logs.txt` (mode 700 directory), `docker compose ps`, `docker inspect`, `git log -1`, and a fresh `backup.sh` dump of the current state. Do not restart containers just to see what happens: restarts lose in-memory state and rotate logs.
2. Keep a timeline (UTC): what was seen, by whom, what was done. Facts, not guesses.
3. Limit access to the evidence to named people. Evidence contains personal data.
4. Contain first (close registration, rotate the secret, revoke sessions), then investigate, then recover, then review.
5. Do not delete anything that may be a legal record: ordinary logs are rotated by size only, nginx traffic logs are untouched (L-8).
6. Tell the people affected only after the controller decides what to say and when. Do not improvise statements.

## Containment tools that exist

| Need                           | Command                                                                                                                                                           |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Close sign-ups                 | set `REGISTRATION_MODE=closed` in `.env`, `docker compose up -d api`                                                                                              |
| End every session              | `docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -c "DELETE FROM session"'` (everyone signs in again), or rotate `BETTER_AUTH_SECRET` |
| Revoke one user's sessions     | the user, via Settings, or `DELETE FROM session WHERE "userId" = '<id>'`                                                                                          |
| Stop the site                  | `docker compose stop nginx` (API stays up internally) or stop the tunnel at the Cloudflare side                                                                   |
| Check ledger and restore state | `ledger-cli status`                                                                                                                                               |

## 1. A user's account is compromised

Signs: reports of actions they did not take; sessions in their list they do not recognise; failed-login bursts for the name.

1. Preserve evidence (above). 2. Ask the user to sign in, then use "end other sessions" and change the password (sign-in clears the limiter counters; a password change ends all sessions and gives the changing browser only its replacement). 3. If they cannot sign in: delete their sessions by SQL, they use the account recovery path you provide (none is automated: there is no email). 4. Review their rooms and chat for abuse. 5. If the account was used to attack others, remove content and consider a ban. Their game history stays.
   Not engineering: whether this is a notifiable breach (usually it concerns one account and is handled with the user).

## 2. A session token is exposed (screenshot, log, shared device)

1. The token is a cookie value, not stored in logs after 6F.1 (redaction), but may exist in older logs and in the user's own copies. 2. Delete that session by SQL or ask the user to end it. 3. If the exposure is wider (several users, a log shared), delete all sessions. 4. If the cause is a leaked `BETTER_AUTH_SECRET`: rotate it first (SECRET-MANAGEMENT). 5. Find and remove the source of the leak; record where it spread.

## 3. Database compromise or suspected exfiltration

1. Contain: close registration, stop the tunnel or nginx, **do not** wipe. 2. Preserve: dump, logs, volumes by snapshot of the stopped stack if feasible. 3. Rotate `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `BETTER_AUTH_SECRET`; do **not** rotate `DELETION_LEDGER_KEY` (BACKUP-RUNBOOK). 4. Password hashes were exposed: users must change passwords (force by deleting all sessions and announcing). 5. Identify what was readable: accounts, display names, chat, game history, hashed passwords, ledger hashes, legal-hold references. 6. Rebuild from a clean image and a verified backup (restore procedure, reconcile, then reopen). Notification analysis belongs to the controller and counsel.

## 4. Personal-data breach (any cause)

1. Contain and preserve as above. 2. Record: when discovered, what categories, how many people, how it happened, what was done. 3. **Hand the record to the controller and counsel for the notification decision**; this project sets no deadline and sends no notice. 4. After resolution, write a post-incident review and change the system so it cannot repeat.

## 5. Accidental deletion (data, account, volume)

1. Stop writing: `docker compose stop api`. 2. Take a safety dump if the database still answers. 3. An account the user deleted themselves is **intentionally irreversible**: the ledger will remove it again from any restore. Explain that, do not try to bypass it. 4. For a dropped table, volume or wrongly run SQL: restore (BACKUP-RUNBOOK §5), accepting that other accounts deleted since the backup are removed again by the ledger. 5. Never delete the `ledgerdata` volume to "make it work".

## 6. Backup corruption

1. `verify-backup.sh` on each backup newest first. 2. A good older backup plus the newest ledger sources is a valid recovery (§4 of the runbook). 3. Run `backup.sh` now; check `status.json`. 4. Find the cause (disk full, interrupted job, storage fault) before the next night. 5. If every copy is bad, the live database is the only copy: protect it.

## 7. Lost `DELETION_LEDGER_KEY`

See "Lost or changed key" in `BACKUP-RUNBOOK.md`. Summary: stop treating ledger files as usable, restore only with the site closed, redo erasures from the request register by hand, decide a new key epoch with counsel. Find the offline copy first (SECRET-MANAGEMENT).

## 8. Failed migration

`MIGRATION-RECOVERY.md`. Summary: the migrate job exits non-zero, the API does not start, `ops-status.sh` shows "failed migrations". Do not edit `_prisma_migrations` by hand. Restore the pre-upgrade backup or follow the documented resolve step for that migration.

## 9. Failed restore

1. The API stays closed (marker present or resurrected accounts): that is correct. 2. Read the script's last lines; fix the named cause (missing newer ledger source, wrong key, stale file). 3. A `pre-restore-*` safety copy of the replaced database exists beside the backups. 4. Rerun after fixing; every step is safe to repeat. 5. Never lift the marker file by hand without a clean reconcile.

## 10. Cloudflare outage

The site is unreachable from outside; the host is unaffected. Check `curl http://127.0.0.1:8110/api/health/ready` on the production host. Nothing in the application needs changing. Do not expose the origin directly to "work around" it: the edge protections (rate limiting by `CF-Connecting-IP`, TLS) assume the tunnel. Announce on whatever channel you already use. Not an application incident unless the tunnel credentials were exposed (SECRET-MANAGEMENT).

## 11. Data-subject requests

Access/export, rectification and erasure are self-service in Settings (6C/6D). Requests that arrive otherwise (no email address is collected, so identity cannot be proven out of band): the controller decides how to verify; engineering can export or delete **only** after the requester proves control of the account (signing in). Keep a register: date, request, decision, date completed, **hold status**. The register is also the source for re-doing deletions after a restore with stale ledger sources.

## 12. Deletion disputes

A user says they deleted an account that exists, or did not delete one that is gone. Evidence: the deletion ledger holds only an HMAC and a time; the journal has the same. They show **that** a deletion happened, not who asked beyond the authenticated session at the time. Do not reconstruct identity from them. Legal holds blocking a deletion are by design; scope of hold is a counsel question (L-6).
