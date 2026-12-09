# Production deployment procedure (restricted release: Phase 6, registration closed)

> **Status: BLOCKED by owner decision D-1 (2026-12-09).** Do not run this procedure until independent off-host deletion-journal durability exists and its legal basis is decided (`RESTRICTED-RELEASE.md` §2, stop condition B2). The procedure is kept ready and checked so that it can be used once that is closed.

One sequential procedure for the operator. **Written from the repository and from the facts reported for the production host. Nothing in it was run on the production host.** Every command was checked against the installer and scripts in this commit (`infrastructure/ops-install/magdurlar-release`, `infrastructure/backup/*`, `compose.yaml`); the application upgrade and its code rollback were rehearsed in an isolated Docker project (`upgrade-rehearsal.sh`), the permission model in a throwaway Linux container (`permission-rehearsal.sh`). Systemd execution, the real Docker daemon on the production host and the Compose forms below with `--project-directory` were not rehearsed on the production host.

This is a deployment of an **engineering checkpoint**, not a launch. It does not open registration, approve any legal text, enable destructive retention or enable off-host copies. It claims no GDPR or KVKK compliance.

Which privacy features and pages are suitable for this restricted release, and the owner decisions D-1 to D-4 that gate it: `RESTRICTED-RELEASE.md`. Read first: `RESTRICTED-RELEASE.md`, `PRODUCTION-INSTALL.md` (installer, ownership, limits), `BACKUP-RUNBOOK.md`, `SECRET-MANAGEMENT.md`, `MIGRATION-RECOVERY.md`, `PRODUCTION-READINESS.md`, `OPERATOR-CHECKLIST.md`.

## 0. Stop conditions (read before starting)

Do not start, or stop and ask, if any of these is true. They are not risks to accept silently.

| #   | Condition                                                                                                                                                                                                                                                                                          | Why                                                                                                                                                                                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | The existing Kopia/R2 job snapshots anything that holds this application's data: `/srv/backups` or `/srv/backups/magdurlar`, `/srv/magdurlar-games`, `/var/lib/docker/volumes`, or the future ledger directory. Check `kopia policy list` and `kopia snapshot list --all` (OPERATOR-CHECKLIST §C). | That is an off-host copy of the database and journal. Phase 6's off-host transfer basis (L-22 to L-26) is not answered and the journal's off-host freshness is not solved (BACKUP-RUNBOOK §5). Remove the path from the source first, or stop and decide with counsel. |
| B2  | **Independent off-host durability and freshness of the deletion journal does not exist yet (owner decision D-1: wait for it).**                                                                                                                                                                    | Without it, deletions do not survive the loss of the host and a restore from an older copy can bring deleted people back. The owner decided not to deploy until it exists; local snapshots do not count.                                                               |
| B3  | The registration state on the live site is not what you expect, or `/api/config` does not answer.                                                                                                                                                                                                  | The post-deploy check compares against it.                                                                                                                                                                                                                             |
| B4  | The Compose network `magdurlar_edge` has a subnet or gateway different from `EDGE_SUBNET` / `EDGE_GATEWAY` / `NGINX_REAL_IP_FROM` in the environment you are about to use (§6).                                                                                                                    | A mismatch makes nginx trust the wrong source for `CF-Connecting-IP` or fail to recreate the network.                                                                                                                                                                  |
| B5  | `sudo magdurlar-release verify` fails at any point.                                                                                                                                                                                                                                                | Nothing may run from a release that does not verify.                                                                                                                                                                                                                   |

## 1. Variables (fish)

Use the same shell for the whole procedure. Replace the commit with the 40-character id you tested and reviewed, taken from the pull request page or your notes, not from the checkout.

```fish
set -g COMMIT <40-hex commit>
set -g MGC docker compose -p magdurlar --project-directory /opt/magdurlar-ops/current --env-file /etc/magdurlar-games/stack.env -f /opt/magdurlar-ops/current/compose.yaml
set -g STAMP (date -u +%Y%m%dT%H%M%SZ)
set -g PRE /var/lib/magdurlar-predeploy/$STAMP
```

`$MGC` is used as `sudo $MGC ...`. Root only ever reads Compose definitions from the root-owned release, never from `/srv/magdurlar-games`. For commands that inspect existing containers before the new release is active, the procedure uses `docker ps --filter label=...` instead of `docker compose`, for the same reason.

## 2. Pre-deployment health and registration check (read-only)

```fish
set -g PORT (sed -n 's/^HTTP_PORT=//p' /srv/magdurlar-games/.env)    # also set MG_HTTP_PORT in backup.env to this value
test -n "$PORT"; or set -g PORT 8110
curl -sS -o /dev/null -w 'ready=%{http_code}\n' http://127.0.0.1:$PORT/api/health/ready
curl -sS http://127.0.0.1:$PORT/api/config; echo
sudo docker ps --filter label=com.docker.compose.project=magdurlar --format '{{.Names}}  {{.Image}}  {{.Status}}'
df -h /var/lib/docker /srv
systemctl --failed --no-pager
```

Write down: the registration mode shown, the running image names/ids, the free disk. Expect `ready=200`. If `/api/config` says registration is open, that is the current Phase 5 behaviour; Phase 6 will close it (§9). Check B1 and B3 now (OPERATOR-CHECKLIST §C, §D, §E, §F, §G).

## 3. Preserve existing Docker logs and protect the pre-deployment state

Recreating the containers discards their logs. Keep them first, in a root-only directory. They contain IP addresses and request lines; this keeps them, it does not decide how long. The retention period is an open owner question (L-8).

```fish
sudo install -d -m 0700 -o root -g root /var/lib/magdurlar-predeploy $PRE
for c in (sudo docker ps -aq --filter label=com.docker.compose.project=magdurlar)
    set -l name (sudo docker inspect $c --format '{{index .Config.Labels "com.docker.compose.service"}}')
    sudo sh -c "umask 077; docker logs --timestamps $c > $PRE/log-$name.txt 2>&1"
end
sudo ls -l $PRE
```

## 4. Protected database and configuration backups

The new backup scripts need the Phase 6 API container (`ledger-cli`), so the **pre-deployment dump is the manual `pg_dump`** from MIGRATION-RECOVERY, taken with `docker exec` into the running Postgres container and written root-only.

```fish
set -g PG (sudo docker ps -q --filter label=com.docker.compose.project=magdurlar --filter label=com.docker.compose.service=postgres)
test (count $PG) -eq 1; or echo "STOP: expected exactly one postgres container"
sudo sh -c "umask 077; docker exec $PG sh -c 'pg_dump -Fc -U \"\$POSTGRES_USER\" \"\$POSTGRES_DB\"' > $PRE/phase5.dump"
sudo test -s $PRE/phase5.dump; and echo "dump not empty"
sudo sh -c "docker exec -i $PG pg_restore --list < $PRE/phase5.dump | head -5"
sudo sha256sum $PRE/phase5.dump
```

Configuration (no secret is printed; the files stay root-only):

```fish
sudo cp -p /srv/magdurlar-games/.env $PRE/dot-env
sudo sh -c "cd /srv/magdurlar-games && git rev-parse HEAD > $PRE/checkout-commit.txt; git status --short >> $PRE/checkout-commit.txt"
sudo docker ps --filter label=com.docker.compose.project=magdurlar --format '{{.Names}} {{.Image}} {{.ID}}' | sudo tee $PRE/running-images.txt >/dev/null
sudo docker network inspect magdurlar_edge --format '{{range .IPAM.Config}}{{.Subnet}} gw={{.Gateway}}{{end}}' | sudo tee $PRE/edge-network.txt
sudo ls -l $PRE
```

The dump is unencrypted and holds everything. It stays on this host in a root-only directory and is **not** added to any Kopia source (B1). Delete it by hand when you have decided it is no longer needed.

## 5. Release identification and the root-owned operational installation

Follow `PRODUCTION-INSTALL.md` §3 exactly: archive the commit, read the installer, install `/usr/local/sbin/magdurlar-release` yourself, then install the release.

```fish
cd /srv/magdurlar-games
git cat-file -e $COMMIT^{commit}; and echo "commit exists"
mkdir -p -m 700 ~/mg-release
git archive --format=tar.gz -o ~/mg-release/release.tar.gz $COMMIT
git show $COMMIT:infrastructure/ops-install/magdurlar-release > ~/mg-release/magdurlar-release
set -g SHA (sha256sum ~/mg-release/release.tar.gz | cut -d' ' -f1)
echo $SHA
```

Compare `$COMMIT` with the commit on the pull request page, and note `$SHA` (it is what `install` checks). Then:

```fish
less ~/mg-release/magdurlar-release
sudo install -m 0755 -o root -g root ~/mg-release/magdurlar-release /usr/local/sbin/magdurlar-release
sudo install -d -m 0755 -o root -g root /opt/magdurlar-ops
sudo magdurlar-release install ~/mg-release/release.tar.gz --commit $COMMIT --sha256 $SHA
sudo magdurlar-release list
```

The full `verify` needs the environment files and the backup directory, which come in §6 and §7; run it there. `install` already refused a tarball whose SHA-256 differs from `$SHA`.

**Image identification.** The images are built from the release directory (`context: .`), and nothing embeds the commit in the image. Identify what runs by the active release plus the image ids, and write both down after §8:

```fish
sudo cat /opt/magdurlar-ops/current/RELEASE
sudo $MGC images
```

## 6. Environment, trusted Compose definition and edge gateway

### 6.1 stack.env and the ledger key

`/etc/magdurlar-games/stack.env` is a root-only copy of the production environment; from now on the stack is deployed from it. Create it (and `backup.env`) as in `PRODUCTION-INSTALL.md` §3, **then**:

```fish
set -g OPGROUP (id -gn)      # the operator group that may READ backups; check it: echo $OPGROUP
sudo install -m 0640 -o root -g $OPGROUP /opt/magdurlar-ops/releases/$COMMIT/infrastructure/systemd/backup.env.example /etc/magdurlar-games/backup.env
sudo sed -i "s/^BACKUP_GROUP=.*/BACKUP_GROUP=$OPGROUP/" /etc/magdurlar-games/backup.env
sudo install -m 0600 -o root -g root /srv/magdurlar-games/.env /etc/magdurlar-games/stack.env
sudoedit /etc/magdurlar-games/backup.env      # check every path; MG_HTTP_PORT must equal HTTP_PORT of the stack
```

Edit `stack.env` only with `sudoedit` and make sure it contains, and does not contradict: `REGISTRATION_MODE=closed`, `RETENTION_MODE=dry-run`, no `COMPLIANCE_LAUNCH_APPROVED=true`, `RETENTION_EXECUTE_POLICIES=` empty, `ENABLE_TEST_GAMES=false`, no `LEGAL_CONFIG_FILE`. Check by name and value of non-secret settings only:

```fish
sudo grep -E '^(REGISTRATION_MODE|RETENTION_MODE|RETENTION_EXECUTE_POLICIES|COMPLIANCE_LAUNCH_APPROVED|ENABLE_TEST_GAMES|LEGAL_CONFIG_FILE|PUBLIC_ORIGIN|HTTP_PORT|NGINX_REAL_IP_FROM|EDGE_SUBNET|EDGE_GATEWAY)=' /etc/magdurlar-games/stack.env
```

**`DELETION_LEDGER_KEY`: generate it once, without printing it.** If it already exists, do not generate another: a different key makes every earlier ledger unusable (SECRET-MANAGEMENT).

```fish
if sudo grep -q '^DELETION_LEDGER_KEY=.' /etc/magdurlar-games/stack.env
    echo "a key already exists: do NOT generate another"
else
    sudo sh -c 'umask 077; printf "DELETION_LEDGER_KEY=%s\n" "$(openssl rand -hex 32)" >> /etc/magdurlar-games/stack.env'
    sudo grep -c '^DELETION_LEDGER_KEY=.' /etc/magdurlar-games/stack.env     # prints 1; the value is not shown
end
sudo ls -l /etc/magdurlar-games/stack.env                                       # -rw------- root root
```

**Offline key backup (do this now, before the key protects anything).** On your own terminal only (no screen sharing, no chat, no ticket), read it once, store it in your password manager **and** an offline copy that is not on this host and not in any backup source, then clear the screen:

```fish
sudo sed -n 's/^DELETION_LEDGER_KEY=//p' /etc/magdurlar-games/stack.env
clear
```

Record in your offline inventory when and where the copies are. A backup of the data without the key cannot be reconciled automatically (BACKUP-RUNBOOK, "Limits of key-loss recovery").

### 6.2 Trusted Compose definition

The release's `compose.yaml` is the definition. Check that it renders with the production environment and print only the service and network skeleton, never the environment values:

```fish
sudo $MGC config --services
sudo $MGC config --quiet; and echo "compose config valid"
```

`docker compose config` prints secrets; never run it without `--quiet` or `--services` where anyone can read the terminal or its output is stored.

### 6.3 Edge gateway and trusted proxy (check B4)

nginx trusts `CF-Connecting-IP` only from `NGINX_REAL_IP_FROM`, which must be the gateway of the `edge` network that the host-published port arrives through (the existing Cloudflare Tunnel connects to `127.0.0.1:$PORT`).

```fish
sudo docker network inspect magdurlar_edge --format '{{range .IPAM.Config}}{{.Subnet}} gw={{.Gateway}}{{end}}'
sudo grep -E '^(NGINX_REAL_IP_FROM|EDGE_SUBNET|EDGE_GATEWAY)=' /etc/magdurlar-games/stack.env
```

The subnet and gateway must equal `EDGE_SUBNET` / `EDGE_GATEWAY` (if the variables are absent the defaults are `172.31.89.0/24` and `172.31.89.1`), and `NGINX_REAL_IP_FROM` must equal the gateway with `/32` (default `172.31.89.1/32`). Stop if not. After the deployment (§8) confirm the rendered nginx configuration:

```fish
sudo $MGC exec nginx nginx -T 2>/dev/null | grep -E 'set_real_ip_from|real_ip_header'
ss -ltn | grep ":$PORT "          # published on 127.0.0.1 only
```

## 7. Backup directory and activation (no timers)

Follow `PRODUCTION-INSTALL.md` §3 for the backup directory (look before you change it; move existing backups aside rather than handing a directory with old contents to root), then:

```fish
sudo install -d -m 0700 -o root -g root /var/lib/magdurlar-ops
sudo magdurlar-release activate $COMMIT
sudo magdurlar-release verify
sudo systemd-analyze verify /etc/systemd/system/magdurlar-*.service /etc/systemd/system/magdurlar-*.timer
systemctl list-timers 'magdurlar-*'      # must show none: activation enables nothing
```

## 8. Migrate and deploy

The `api` container applies no migration itself; the `migrate` service does. Run it explicitly with the API stopped, so no old API runs against a half-migrated schema and the result is visible.

```fish
sudo $MGC build
sudo $MGC stop api                                   # the site is down from here until the last step of this section
sudo $MGC up -d postgres redis
sudo $MGC run --rm --no-deps migrate                 # expect: both Phase 6 migrations applied, no error
sudo $MGC up -d
sudo $MGC ps
```

If `migrate` fails with a lock timeout or "current transaction is aborted", the migration applied nothing; follow `MIGRATION-RECOVERY.md` ("Upgrade from Phase 5"), using

```fish
sudo $MGC run --rm --no-deps migrate bun run --cwd packages/database prisma migrate resolve --rolled-back 20261208120000_privacy_lifecycle
```

and then repeat `sudo $MGC run --rm --no-deps migrate`. (That Compose form of the command was not rehearsed; the Prisma behaviour was.)

Record the new image ids: `sudo $MGC images`, with `sudo cat /opt/magdurlar-ops/current/RELEASE`.

## 9. Post-deployment checks

```fish
curl -sS -o /dev/null -w 'ready=%{http_code}\n' http://127.0.0.1:$PORT/api/health/ready      # 200
curl -sS http://127.0.0.1:$PORT/api/config; echo                                          # "registrationMode":"closed"
sudo $MGC run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts status
```

Expect in the `status` output: `"keyConfigured":true`, `"journalConfigured":true`, journal `invalid` empty/false and `keyMismatch` false, `"resurrected":0`, `"restorePending":false` or null. Anything else: stop, do not continue to the backups, see BACKUP-RUNBOOK ("Damaged journal") and INCIDENT-RESPONSE.

Retention must be dry-run only:

```fish
sudo $MGC logs api 2>&1 | grep -m3 'retention'        # a "retention run" line; counts only, nothing removed
sudo $MGC exec api printenv RETENTION_MODE REGISTRATION_MODE COMPLIANCE_LAUNCH_APPROVED RETENTION_EXECUTE_POLICIES
```

Expect `dry-run`, `closed`, `false`, and an empty last line. (`printenv` prints these three non-secret settings only.)

**Registration is rejected: direct confirmation.** The request is refused before any account is created; the body is irrelevant and is deliberately invalid. The `Origin` header must equal `PUBLIC_ORIGIN` (the API checks it).

```fish
set -g ORIGIN (sudo sed -n 's/^PUBLIC_ORIGIN=//p' /etc/magdurlar-games/stack.env)
curl -sS -o - -w '\nstatus=%{http_code}\n' -X POST -H "Origin: $ORIGIN" -H 'content-type: application/json' --data '{}' http://127.0.0.1:$PORT/api/register
```

Expect `status=403` and the code `REGISTRATION_CLOSED`. Any other answer (especially a 400 or 201) means registration is **not** closed: stop and set it closed in `stack.env` (`sudoedit`), then `sudo $MGC up -d api` and repeat.

Privacy features and legal pages, through the loopback port (the Cloudflare Tunnel is not touched): `/en/legal/privacy`, `/yasal/gizlilik`, `/en/legal/requests`, `/veri-talepleri`, `/yasal` each return 200 (the single-page app) and show the visible draft warning in a browser. Sign in with an existing account you own and open the Privacy Center: sessions list, export download, the deletion confirmation dialog (**cancel it; do not delete an account in this check**).

Also: `curl -sS http://127.0.0.1:$PORT/api/legal/operator` must say the operator is not configured (this is correct until the legal identity file exists); ordinary play (create a room, one game) works.

## 10. Manual backup and ledger snapshot, then the sandbox check

Run the real scripts **by hand** through the verified wrapper before any timer exists.

```fish
sudo magdurlar-release run backup-run.sh
sudo magdurlar-release run ledger-snapshot.sh
sudo magdurlar-release run ops-status.sh
sudo ls -la /srv/backups/magdurlar                     # root:<operator-group> 2750; files 640
ls /srv/backups/magdurlar                              # as the operator: readable
touch /srv/backups/magdurlar/x                         # as the operator: must fail (permission denied)
```

`ops-status.sh` must exit 0 (or 1 with only the "no backup older than..." style warnings you understand). Registration `closed` matches `EXPECT_REGISTRATION=closed` in `backup.env`.

**Systemd sandbox against real Docker.** The container permission rehearsal could not prove that the four-capability set (`CAP_CHOWN CAP_FSETID CAP_DAC_OVERRIDE CAP_FOWNER`), `ProtectSystem=strict` and the private `DOCKER_CONFIG` are enough for the full `pg_dump` through Docker. Prove it on the production host by starting the service once, by hand, through systemd, and reading its result; this runs a real backup but enables no timer:

```fish
sudo systemctl start magdurlar-backup.service
systemctl status magdurlar-backup.service --no-pager
sudo journalctl -u magdurlar-backup.service --no-pager -n 60
sudo systemctl start magdurlar-ledger-snapshot.service; sudo systemctl start magdurlar-ops-status.service
systemctl --failed --no-pager
```

All three must finish successfully. If a unit fails on a permission or capability error, **stop**: do not widen the sandbox on the spot and do not add anything to the `docker` group. Report the exact journal lines; the units are adjusted in the repository and reinstalled as a new release (`PRODUCTION-INSTALL.md` §6). Until all three pass, no timer is enabled.

Test restore on a **copy** at least once before relying on the backups: `sudo magdurlar-release run rehearse-restore.sh /srv/backups/magdurlar/backup-<UTC> --ledger ... --journal ...` (BACKUP-RUNBOOK §5). It does not touch the live database.

## 11. Timer activation (only after §10 passed)

```fish
sudo magdurlar-release verify
sudo systemctl enable --now magdurlar-backup.timer magdurlar-ledger-snapshot.timer magdurlar-ops-status.timer
systemctl list-timers 'magdurlar-*'
```

Schedules: backup daily 02:30, ledger snapshot every 15 minutes, ops check every 5 minutes. The next morning read `systemctl --failed`, `sudo journalctl -u magdurlar-backup.service -n 50` and `sudo magdurlar-release run ops-status.sh`. **No Kopia or R2 job is created or changed.**

## 12. Rollback

### 12.1 Distinguish the two things

|                            | Code rollback                                                                     | Database restoration                                                                   |
| -------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| What it does               | Runs the previous (Phase 5) code against the **same, already migrated** database. | Replaces the database content with an older state.                                     |
| Effect on deleted accounts | None: deleted stays deleted.                                                      | **Brings every account deleted after the backup back.**                                |
| Effect on legal holds      | None.                                                                             | **Loses holds placed after the backup** unless reapplied from an independent register. |
| Effect on newer data       | None.                                                                             | Loses everything written since the backup.                                             |
| When                       | Application misbehaves, data is fine.                                             | Data lost or damaged. A decision, not a reflex.                                        |

**Never restore the database to fix an application problem.** Roll the code back first. The migration has no down script; Phase 5 runs on the migrated schema (MIGRATION-RECOVERY, "Rollback"; rehearsed).

### 12.2 Code rollback (database untouched)

Stage the Phase 5 code **before** the deployment, root-owned, so an emergency never builds from the operator-writable checkout (do this once in §5; it enables nothing):

```fish
cd /srv/magdurlar-games
git archive --format=tar dd47a9c | sudo sh -c 'mkdir -p /opt/magdurlar-ops/phase5-dd47a9c && tar -x --no-same-owner -C /opt/magdurlar-ops/phase5-dd47a9c'
sudo chown -R root:root /opt/magdurlar-ops/phase5-dd47a9c
sudo chmod -R go-w /opt/magdurlar-ops/phase5-dd47a9c
```

To roll back:

```fish
set -g MG5 docker compose -p magdurlar --project-directory /opt/magdurlar-ops/phase5-dd47a9c --env-file /etc/magdurlar-games/stack.env -f /opt/magdurlar-ops/phase5-dd47a9c/compose.yaml
sudo $MGC stop api
sudo $MG5 up -d --build
sudo $MG5 ps
curl -sS http://127.0.0.1:$PORT/api/config; echo
```

- **Registration:** Phase 5 ignores `COMPLIANCE_LAUNCH_APPROVED` and honours `REGISTRATION_MODE`. Keep `REGISTRATION_MODE=closed` in `stack.env` (§6.1), so the rollback cannot reopen it. Confirm with `/api/config`.
- **Timers:** the Phase 6 timers and `magdurlar-release verify` do not understand Phase 5. Stop them first: `sudo systemctl disable --now magdurlar-backup.timer magdurlar-ledger-snapshot.timer magdurlar-ops-status.timer`.
- **While Phase 5 runs**, nothing enforces the deletion ledger or legal holds and `lastActiveAt` is not updated. Do not run retention, do not place or lift a hold, and do not offer account deletion until Phase 6 is back; afterwards treat inactivity counts as understated (MIGRATION-RECOVERY).
- The deletion journal and its Docker volume are untouched, so nothing is lost or resurrected by this step.

Return to Phase 6: `sudo $MG5 stop api; sudo $MGC up -d`, then repeat §9 and re-enable the timers.

### 12.3 Database restoration

Only when the data, not the code, is the problem. A restore **resurrects deleted accounts and drops newer holds**, so it is never done by hand with `pg_restore`:

1. Keep the site closed. Do not lift any marker by hand.
2. Gather the **independent** current legal-hold register (a JSON file you maintain outside the application, `BACKUP-RUNBOOK` "Legal holds: independent case register") **and** the newest deletion journal/ledger you have (live ones first; an off-host copy does not exist, see §13).
3. Rehearse, then restore through the wrapper, which applies holds **before** it erases anything:

```fish
sudo magdurlar-release run rehearse-restore.sh /srv/backups/magdurlar/backup-<UTC> --ledger <ledger.json> --journal <journal.jsonl>
sudo magdurlar-release run restore.sh /srv/backups/magdurlar/backup-<UTC> --confirm-replace-database --holds-register <register.json> --ledger <ledger.json> --journal <journal.jsonl> --covers-until <UTC time>
```

Order enforced by the script: verify the backup, check the sources are newer than the backup, take a safety dump, drop and restore, expire every restored session, restore holds from every ledger file, **apply the register**, only then erase journalled accounts; exit 3 means held accounts came back and were not erased. If you have no register, you must say so explicitly with `--no-holds-register` and the script warns (that means holds placed since the backup are lost: re-enter them from your case files before opening anything). The API is never started by the script: read `ledger-cli.ts status` (`resurrected` must be 0), then `sudo $MGC up -d api`.

4. The pre-deployment dump (`$PRE/phase5.dump`) is **not** a `restore.sh` input (it has no manifest or ledger) and restoring it rolls the schema back and discards everything since the deployment. It is a last resort for a failed migration before any Phase 6 user activity, and its use is the owner's decision with the register in hand. There is no scripted command for it.

## 13. What this deployment does not provide

- **Off-host durability of the deletion journal.** Nothing leaves the production host. The 15-minute snapshots write a second copy to the same disk; they do **not** make a deletion survive the loss of the host, and a restore from an older copy brings deleted people back until the request register is used to delete them again. Treat "deletion survives host loss" as not guaranteed.
- Kopia/R2 upload, any new processor, any transfer.
- Real systemd/Docker verification of the sandbox until §10 passes.
- Legal approval of any text, operator identities, a verified privacy mailbox, joint-controller arrangements, backup retention periods, VERBIS and Turkish/international obligations.
