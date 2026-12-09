# systemd units for the production host

Written for a host where **only root may use Docker** (no `docker` group membership for anyone, no new service account, no passwordless sudo). **Nothing here is installed or enabled by the repository.** The procedure, ownership table, update and integrity steps and the limitations are in `docs/phase6/PRODUCTION-INSTALL.md`; read that first.

| Unit                        | Runs (from the root-owned release)      | When             |
| --------------------------- | --------------------------------------- | ---------------- |
| `magdurlar-backup`          | `backup-run.sh`: backup, then verify it | daily, 02:30     |
| `magdurlar-ledger-snapshot` | `ledger-snapshot.sh`                    | every 15 minutes |
| `magdurlar-ops-status`      | `ops-status.sh`                         | every 5 minutes  |

Design points:

- The services run as **root** and execute only `/opt/magdurlar-ops/current/...`, a root-owned, versioned, hash-verified copy installed with `/usr/local/sbin/magdurlar-release`. They never execute anything from `/srv/magdurlar-games`.
- Every service starts with `magdurlar-release verify`; a tampered release, environment file, program or backup directory stops it.
- Environment: `/etc/magdurlar-games/backup.env` (paths; template `backup.env.example`) and `/etc/magdurlar-games/stack.env` (root-only copy of `.env`).
- Output goes to a root-owned `BACKUP_DIR` with group `BACKUP_GROUP` read access, so an unprivileged Kopia run could snapshot it later. No Kopia or upload unit exists here, on purpose.
- If you change `BACKUP_DIR`, change `ReadWritePaths=` in the three services (a drop-in is cleaner).

Check without installing: `infrastructure/scripts/permission-rehearsal.sh` (throwaway Debian container; needs Docker and network).
