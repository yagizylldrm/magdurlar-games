# systemd examples (not installed)

Examples for the Nitro host. **Nothing here is installed or enabled by the repository**: read, adapt the paths and
user, then install them yourself (`docs/phase6/BACKUP-RUNBOOK.md`, "Scheduling"). They run the scripts in
`infrastructure/backup/` and need no secret of their own: the secrets stay in `/srv/magdurlar-games/.env`, which
`docker compose` already reads.

| Unit                        | Runs                                                  | When                                                           |
| --------------------------- | ----------------------------------------------------- | -------------------------------------------------------------- |
| `magdurlar-backup`          | `backup.sh` then `verify-backup.sh` on the new backup | daily, 02:30                                                   |
| `magdurlar-ledger-snapshot` | `ledger-snapshot.sh`                                  | every 15 minutes                                               |
| `magdurlar-ops-status`      | `ops-status.sh`                                       | every 5 minutes (a failing unit shows in `systemctl --failed`) |

Environment file `/etc/magdurlar-games/backup.env` (mode 600, owned by the service user; it holds paths only):

```ini
BACKUP_DIR=/srv/backups/magdurlar
BACKUP_COMPOSE=docker compose -p magdurlar --env-file /srv/magdurlar-games/.env -f /srv/magdurlar-games/compose.yaml
MG_HTTP_PORT=8110
EXPECT_REGISTRATION=closed
```

The backup directory is local. Getting it off the host (the existing Kopia to R2 workflow or anything else) is a
separate step that the owner decides: see "Offsite copies and Kopia" in `BACKUP-RUNBOOK.md`.
