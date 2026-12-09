# Production host operational installation (root-owned, versioned)

Procedure for the home server. **Written from the facts reported for the production host; nothing here was run on the production host.** The permission model was rehearsed in a throwaway Linux container (`infrastructure/scripts/permission-rehearsal.sh`, results in `docs/reviews/phase6f.md`), with a stand-in `docker`. Not legal advice.

## 1. Facts and the model they force

| Fact (reported)                                                                                        | Consequence                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a current Docker Engine; socket `root:docker` 0660; the operator (uid/gid 1000) is **not** in `docker` | Whoever can use Docker is root-equivalent. The timers therefore run as **root**; no service account is created and nobody is added to `docker`.        |
| `/srv/magdurlar-games` is the checkout, writable by the operator                                       | Root must **never execute or read definitions from it**: scripts, `compose.yaml`, nginx template, environment.                                         |
| `/srv/backups/magdurlar` is `<operator>:<operator-group>` 0700                                         | Root must not write into a directory an unprivileged user owns (they could plant symlinks that root follows). It becomes `root:<operator-group>` 2750. |
| `/etc/magdurlar-games` is `root:<operator-group>` 0750                                                 | Good: the operator can read, not write. Environment files inside are root-owned.                                                                       |
| Kopia runs as the operator user; privileged preparation is separate from snapshots                     | Root writes backups group-readable for the operator group; the unprivileged Kopia run (disabled for now) reads them.                                   |

Security assumptions (the limits are in §8):

1. **Root is trusted; the operator account is trusted only through `sudo` with a password.** The model protects against code that runs _as the operator_ or any other non-root user (a compromised Kopia job, browser, editor extension, a script in the checkout) changing what **root runs automatically**. It does not protect against someone who has the operator's sudo password.
2. There is **no passwordless sudo** rule. Interactive operations use `sudo` with the password.
3. Docker, Bash and the other programs the scripts use are root-owned system files (`magdurlar-release verify` checks it).

## 2. Layout and ownership

| Path                                             | Owner:group           | Mode                       | Holds                                                                                  |
| ------------------------------------------------ | --------------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| `/usr/local/sbin/magdurlar-release`              | root:root             | 0755                       | the installer/verifier (trust anchor, installed by a human after reading it)           |
| `/opt/magdurlar-ops/`                            | root:root             | 0755                       |                                                                                        |
| `/opt/magdurlar-ops/releases/<40-hex commit>/`   | root:root (all files) | dirs 0755, files 0644/0755 | one immutable release: `compose.yaml`, `infrastructure/`, `MANIFEST.sha256`, `RELEASE` |
| `/opt/magdurlar-ops/current`                     | root:root symlink     |                            | the active release                                                                     |
| `/etc/magdurlar-games/`                          | root:<operator-group> | 0750                       | existing                                                                               |
| `/etc/magdurlar-games/backup.env`                | root:<operator-group> | 0640                       | paths and flags only, no secrets                                                       |
| `/etc/magdurlar-games/stack.env`                 | root:root             | 0600                       | root-owned copy of the production `.env` (secrets)                                     |
| `/etc/systemd/system/magdurlar-*.service/.timer` | root:root             | 0644                       | copied from the active release by `activate`                                           |
| `/srv/backups/magdurlar/`                        | root:<operator-group> | **2750** (setgid)          | backups; files 0640, the operator group                                                |
| `/var/lib/magdurlar-ops/`                        | root:root             | 0700                       | the backup lock and `ops-status` state (kept out of the readable backup tree)          |

## 3. One-time installation

Run as the operator in fish. Choose the exact commit you have reviewed and tested; write down its 40-character id from a source other than the checkout (the GitHub page, your notes).

```fish
set -l COMMIT <40-hex commit>
cd /srv/magdurlar-games
git cat-file -e $COMMIT^{commit}; and echo "commit exists"
mkdir -p -m 700 ~/mg-release
git archive --format=tar.gz -o ~/mg-release/release.tar.gz $COMMIT
git show $COMMIT:infrastructure/ops-install/magdurlar-release > ~/mg-release/magdurlar-release
set -l SHA (sha256sum ~/mg-release/release.tar.gz | cut -d' ' -f1)
echo $SHA
```

Read the installer, then install it (this copy is the trust anchor; later updates of the tool itself go through the same reading step):

```fish
less ~/mg-release/magdurlar-release
sudo install -m 0755 -o root -g root ~/mg-release/magdurlar-release /usr/local/sbin/magdurlar-release
```

Create the root-owned locations and install the release:

```fish
sudo install -d -m 0755 -o root -g root /opt/magdurlar-ops
sudo magdurlar-release install ~/mg-release/release.tar.gz --commit $COMMIT --sha256 $SHA
```

Environment files (from the root-owned release, not from the checkout):

```fish
set -g OPGROUP (id -gn)      # the operator group that may READ backups; check it: echo $OPGROUP
sudo install -m 0640 -o root -g $OPGROUP /opt/magdurlar-ops/releases/$COMMIT/infrastructure/systemd/backup.env.example /etc/magdurlar-games/backup.env
sudo sed -i "s/^BACKUP_GROUP=.*/BACKUP_GROUP=$OPGROUP/" /etc/magdurlar-games/backup.env
sudo install -m 0600 -o root -g root /srv/magdurlar-games/.env /etc/magdurlar-games/stack.env
sudoedit /etc/magdurlar-games/backup.env     # check every path; BACKUP_GROUP must be your group (set above)
```

`stack.env` is a **copy** of the production `.env`. Keep them identical: after any `.env` change, copy it again the same way, and deploy from the root-owned release (`docker compose -p magdurlar --project-directory /opt/magdurlar-ops/current --env-file /etc/magdurlar-games/stack.env -f /opt/magdurlar-ops/current/compose.yaml ...`) so the root tools and the running stack share one definition. Root-run one-off containers (`compose run`) use the release's `compose.yaml`; a stack started from a different, older definition would differ.

The backup directory. **Look before you change it.**

```fish
ls -la /srv/backups/magdurlar
```

If it is empty (or holds only things you have decided to discard), hand it to root:

```fish
sudo chown root:$OPGROUP /srv/backups/magdurlar
sudo chmod 2750 /srv/backups/magdurlar
sudo install -d -m 0700 -o root -g root /var/lib/magdurlar-ops
```

If it already holds backups, stop: move them aside (`sudo mv /srv/backups/magdurlar /srv/backups/magdurlar.old`, keep or delete them as you decide) and create the new directory as above. A directory the operator still owns is refused by the scripts when run as root.

Activate (verifies, installs the unit files, switches `current`; **enables nothing**):

```fish
sudo magdurlar-release activate $COMMIT
sudo magdurlar-release verify
sudo systemd-analyze verify /etc/systemd/system/magdurlar-*.service /etc/systemd/system/magdurlar-*.timer
```

First backup by hand, then read the result before any timer exists:

```fish
sudo magdurlar-release run backup-run.sh
sudo ls -la /srv/backups/magdurlar          # root:<operator-group> 2750, files 640
ls /srv/backups/magdurlar                   # as the operator: readable
touch /srv/backups/magdurlar/x              # as the operator: must fail
```

Enable the timers yourself when satisfied (schedules: backup daily 02:30, ledger snapshot every 15 minutes, status every 5 minutes):

```fish
sudo systemctl enable --now magdurlar-backup.timer magdurlar-ledger-snapshot.timer magdurlar-ops-status.timer
systemctl list-timers 'magdurlar-*'
```

## 4. What protects root from the operator-writable world

- **Code and definitions:** units execute `/opt/magdurlar-ops/current/...` only. The release is unpacked from a tarball, normalised to root ownership and `0644/0755`, hashed (`MANIFEST.sha256`) and never edited. Symlinks, devices, absolute or `..` paths in the tarball are refused.
- **Environment:** only `/etc/magdurlar-games/backup.env` (paths) and `stack.env` (secrets), both root-owned in a directory the operator cannot write.
- **Executables:** the units fix `PATH` to system directories; `verify` checks that each program the scripts call resolves to a root-owned file in a root-owned chain, and that Docker's plugin directories are root-owned. `DOCKER_CONFIG` points at a private runtime directory, so a `~/.docker` of any user is never read.
- **Output location:** the scripts refuse, when run as root, a `BACKUP_DIR` that is a symlink, not root-owned, or group/other-writable.
- **Check before every run:** each service starts with `ExecStartPre=/usr/local/sbin/magdurlar-release verify`. A failure shows in `systemctl --failed` and the journal, and nothing runs.
- **Sandbox:** `ProtectSystem=strict`, `ReadWritePaths=` the backup directory only, `ProtectHome`, `PrivateTmp`, `NoNewPrivileges`, a four-capability bounding set (`CAP_CHOWN`, `CAP_FSETID`, `CAP_DAC_OVERRIDE`, `CAP_FOWNER`), `UMask=0027`. `systemd-analyze security` rates the backup unit about 5.7 "MEDIUM": it must talk to Docker, which is root-equivalent, so it cannot be locked down further.
- **Backup output:** `BACKUP_GROUP` makes directories `2750` and files `0640` in the operator group; nobody gets write access; unrelated users get nothing. Without `BACKUP_GROUP` everything is owner-only. Secrets are not in backups; the ledger snapshot names legal-hold subjects, so the group is trusted with that.

## 5. Integrity verification

Anytime, and automatically before each run:

```fish
sudo magdurlar-release verify              # the active release, environment files, backup directory, programs, installed units
sudo magdurlar-release verify <commit>     # a stored release
sudo magdurlar-release list
```

`verify` fails if any file differs from the manifest, a file was added or removed, anything is not root-owned or is group/other-writable, a symlink or setuid file exists, the installed unit files differ from the active release, `stack.env` is not private, `BACKUP_DIR` is not root-owned, or a program the scripts need is writable by a non-root user.

What the check proves, honestly: the files are **the same bytes as at install time** and **not writable by non-root**. That the installed release is the one you intended depends on the commit id and tarball SHA-256 you verified in §3. `git archive` embeds the commit id in the tarball header and the installer compares it, but that header is self-declared, so it is a consistency check, not proof.

## 6. Updating and rolling back

```fish
# as in §3, with the new commit: archive, read the diff of ops-install/ and systemd/, then
sudo magdurlar-release install ~/mg-release/release.tar.gz --commit $NEW --sha256 $SHA
sudo magdurlar-release activate $NEW          # verifies first; installs units; flips `current` atomically
sudo magdurlar-release verify
```

Roll back: `sudo magdurlar-release activate <previous commit>` (releases are immutable and kept; remove old ones by hand when you decide). Updating `/usr/local/sbin/magdurlar-release` itself: read the new copy, `sudo install` it as in §3. Re-run `verify` and `systemd-analyze verify` after every change.

## 7. Running things by hand

```fish
sudo magdurlar-release run backup-run.sh
sudo magdurlar-release run ledger-snapshot.sh
sudo magdurlar-release run ops-status.sh
sudo magdurlar-release run rehearse-restore.sh /srv/backups/magdurlar/backup-<UTC> --ledger ... --journal ...
sudo magdurlar-release run restore.sh /srv/backups/magdurlar/backup-<UTC> --confirm-replace-database --holds-register <file> ...   # BACKUP-RUNBOOK §5
```

`run` verifies, then executes a script of the **active release** with a clean environment containing only `PATH`, a private `DOCKER_CONFIG` and the lines of `backup.env`. It takes a script name, never a path.

## 8. Limitations and open points

- Root-owned installation does not defend against root, against the operator's sudo password, or against anyone who can persuade the operator to run `sudo` on a changed file. A same-user attacker may also reuse the sudo timestamp; consider `Defaults timestamp_timeout=0` for the operator (your decision; not changed here).
- The Compose definition in the release must match the running stack. Nothing here compares them.
- `systemd-analyze verify` and the permission rehearsal ran on Debian in a container with a stand-in `docker`; **the units were not run by systemd, and nothing was run against real Docker, the production host's Linux distribution or the production host.** Capability sufficiency (four capabilities) was exercised through `setpriv` on the ledger snapshot only; the full backup (`pg_dump` through Docker) under that bounding set is first proven by your first manual run.
- If the production host's paths differ (`/bin`, Docker plugin directories), `verify` will say so.
- Kopia/R2 upload is **not** configured and stays disabled pending L-22 to L-26. The off-host durability gap of the deletion journal is **open** (BACKUP-RUNBOOK §5, "The remaining off-host durability gap").
- Registration stays closed; nothing here touches the application's launch gates.
