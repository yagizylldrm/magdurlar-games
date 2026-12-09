#!/usr/bin/env bash
# Runs INSIDE a throwaway Linux container (see ../permission-rehearsal.sh). Rehearses the root-owned install and
# the permission model of the systemd units with a stub `docker`. Prints ok/FAIL lines.
set -uo pipefail
FAILS=0
ok() { printf 'ok    %s\n' "$*"; }
bad() { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }
expect() { [[ "$2" == "$3" ]] && ok "$1" || bad "$1 (got '$2', wanted '$3')"; }
as_op() { setpriv --reuid=1000 --regid=1000 --init-groups "$@"; }
as_other() { setpriv --reuid=1001 --regid=1001 --clear-groups "$@"; }
succeeds() { "$@" >/dev/null 2>&1 && echo yes || echo no; }

SRC=/rehearsal   # read-only mount: release.tar.gz, magdurlar-release, units, sha
COMMIT=$(cat "$SRC/commit")
SHA=$(sha256sum "$SRC/release.tar.gz" | awk '{print $1}')

echo "== host model: operator uid 1000 (no docker group), another user, root-owned locations"
groupadd -g 1000 opuser; useradd -u 1000 -g 1000 -m opuser
groupadd docker; useradd -u 1001 -m intruder
mkdir -p /opt/magdurlar-ops /etc/magdurlar-games /srv/backups/magdurlar /var/lib/magdurlar-ops /srv/magdurlar-games
chmod 755 /opt/magdurlar-ops; chown root:opuser /etc/magdurlar-games; chmod 750 /etc/magdurlar-games
chown root:opuser /srv/backups/magdurlar; chmod 2750 /srv/backups/magdurlar
chmod 700 /var/lib/magdurlar-ops
chown -R opuser:opuser /srv/magdurlar-games   # the operator-writable checkout
install -m 0644 -o root -g root "$SRC/backup.env.example" /etc/magdurlar-games/backup.env
# The example ships a placeholder group; the documented procedure replaces it with the operator's group.
sed -i 's/^BACKUP_GROUP=.*/BACKUP_GROUP=opuser/' /etc/magdurlar-games/backup.env
printf 'POSTGRES_PASSWORD=not-a-real-secret\n' >/etc/magdurlar-games/stack.env; chown root:root /etc/magdurlar-games/stack.env; chmod 600 /etc/magdurlar-games/stack.env

# A stub docker: just enough of `compose ps/exec/run` for ledger-snapshot.sh. root-owned, like the real one.
cat >/usr/local/bin/docker <<'STUB'
#!/bin/sh
# strip "compose ... " options up to the subcommand
case "$*" in
  *"ps --status running -q api"*) echo stubcontainer ;;
  *"exec -T api sh -c"*) echo clear ;;
  *"exec -T api test -f"*) exit 0 ;;
  *"exec -T api cat"*) printf '' ;;
  *"ledger-cli.ts export"*) printf '{"version":3,"exportedAt":"2026-12-10T00:00:00.000Z","keyCheck":"%s","entries":[],"holds":[],"mac":"%s"}\n' "$(printf 'a%.0s' $(seq 64))" "$(printf 'b%.0s' $(seq 64))" ;;
  *"ledger-cli.ts verify-journal"*) cat >/dev/null; echo '{"ok":true}' ;;
  *"ledger-cli.ts verify"*) cat >/dev/null; echo '{"ok":true}' ;;
  *) exit 0 ;;
esac
STUB
chmod 755 /usr/local/bin/docker; chown root:root /usr/local/bin/docker
install -m 0755 -o root -g root "$SRC/magdurlar-release" /usr/local/sbin/magdurlar-release
export MG_NEED_ROOT=1

echo "== install and activate a release (root-owned, versioned)"
magdurlar-release install "$SRC/release.tar.gz" --commit "$COMMIT" --sha256 "$SHA" >/tmp/install.out 2>&1; rc=$?; expect "install succeeds" "$rc" 0; [[ $rc == 0 ]] || sed "s/^/      /" /tmp/install.out
bad_sha=$(magdurlar-release install "$SRC/release.tar.gz" --commit "$COMMIT" --sha256 "$(printf '0%.0s' $(seq 64))" 2>&1; echo "rc=$?"); case "$bad_sha" in *"rc=1"*) ok "a wrong SHA-256 is refused" ;; *) bad "wrong SHA-256 accepted" ;; esac
expect "an installed release cannot be silently replaced" "$(succeeds magdurlar-release install "$SRC/release.tar.gz" --commit "$COMMIT" --sha256 "$SHA")" no
magdurlar-release activate "$COMMIT" >/tmp/activate.out 2>&1; expect "activate succeeds" "$?" 0
R=/opt/magdurlar-ops/releases/$COMMIT
expect "current points into releases" "$(readlink /opt/magdurlar-ops/current)" "$R"
expect "verify passes on a clean install" "$(succeeds magdurlar-release verify)" yes
expect "release tree is owned by root" "$(find "$R" ! -uid 0 | wc -l | tr -d ' ')" 0
expect "nothing in the release is group/other writable" "$(find "$R" -perm /022 | wc -l | tr -d ' ')" 0

echo "== the operator (uid 1000, not root, not docker) cannot change what root executes"
expect "operator cannot write a release script" "$(succeeds as_op sh -c "echo x >> $R/infrastructure/backup/backup.sh")" no
expect "operator cannot replace compose.yaml" "$(succeeds as_op sh -c "echo x >> $R/compose.yaml")" no
expect "operator cannot add a file to the release" "$(succeeds as_op touch "$R/evil")" no
expect "operator cannot re-point current" "$(succeeds as_op ln -sfn /srv/magdurlar-games /opt/magdurlar-ops/current)" no
expect "operator cannot edit the environment files" "$(succeeds as_op sh -c "echo x >> /etc/magdurlar-games/backup.env")" no
expect "operator cannot create files in /etc/magdurlar-games" "$(succeeds as_op touch /etc/magdurlar-games/x)" no
expect "operator cannot edit the installed units" "$(succeeds as_op sh -c "echo x >> /etc/systemd/system/magdurlar-backup.service")" no
expect "operator cannot replace the installer" "$(succeeds as_op sh -c "echo x >> /usr/local/sbin/magdurlar-release")" no
expect "operator cannot read the secret environment file" "$(succeeds as_op cat /etc/magdurlar-games/stack.env)" no
expect "other users cannot read it either" "$(succeeds as_other cat /etc/magdurlar-games/stack.env)" no
expect "operator can read the non-secret paths file" "$(succeeds as_op cat /etc/magdurlar-games/backup.env)" yes
expect "operator cannot use the docker socket group" "$(id -nG opuser | grep -c docker | tr -d ' ')" 0

echo "== tampering is detected before root runs anything"
cp "$R/infrastructure/backup/lib.sh" /tmp/lib.sh.orig
chmod u+w "$R/infrastructure/backup/lib.sh"; echo '# tampered' >>"$R/infrastructure/backup/lib.sh"
expect "a modified script fails verify" "$(succeeds magdurlar-release verify)" no
cp /tmp/lib.sh.orig "$R/infrastructure/backup/lib.sh"; chmod 644 "$R/infrastructure/backup/lib.sh"
expect "restoring the file makes verify pass again" "$(succeeds magdurlar-release verify)" yes
touch "$R/extra.sh"; expect "an added file fails verify" "$(succeeds magdurlar-release verify)" no; rm "$R/extra.sh"
ln -s /etc/passwd "$R/link"; expect "a symlink inside the release fails verify" "$(succeeds magdurlar-release verify)" no; rm "$R/link"
chmod g+w "$R/compose.yaml"; expect "a group-writable file fails verify" "$(succeeds magdurlar-release verify)" no; chmod 644 "$R/compose.yaml"
chown opuser "$R/infrastructure"; expect "an operator-owned directory fails verify" "$(succeeds magdurlar-release verify)" no; chown root "$R/infrastructure"
cp /etc/systemd/system/magdurlar-backup.service /tmp/unit.orig; echo '# x' >>/etc/systemd/system/magdurlar-backup.service
expect "a changed installed unit fails verify" "$(succeeds magdurlar-release verify)" no; cp /tmp/unit.orig /etc/systemd/system/magdurlar-backup.service
install -m 755 -o opuser /dev/null /usr/local/bin/curl; expect "a program the scripts use that the operator can write fails verify" "$(succeeds magdurlar-release verify)" no; rm /usr/local/bin/curl
chmod 644 /etc/magdurlar-games/stack.env; expect "a world-readable secret file fails verify" "$(succeeds magdurlar-release verify)" no; chmod 600 /etc/magdurlar-games/stack.env
chown opuser /etc/magdurlar-games/backup.env; expect "an operator-owned env file fails verify" "$(succeeds magdurlar-release verify)" no; chown root /etc/magdurlar-games/backup.env
chown opuser /srv/backups/magdurlar; expect "an operator-owned backup directory fails verify" "$(succeeds magdurlar-release verify)" no; chown root /srv/backups/magdurlar
expect "verify passes after every repair" "$(succeeds magdurlar-release verify)" yes

echo "== backup output: readable by the operator group, nothing else; lock and state stay private"
# systemd EnvironmentFile format (KEY=value, rest of the line), not shell
while IFS= read -r line; do case "$line" in "#"* | "") ;; *) export "${line%%=*}=${line#*=}" ;; esac; done </etc/magdurlar-games/backup.env
export BACKUP_COMPOSE="docker compose"
CAPS="-all,+chown,+dac_override,+fowner,+fsetid"
setpriv --bounding-set "$CAPS" --inh-caps -all bash /opt/magdurlar-ops/current/infrastructure/backup/ledger-snapshot.sh >/tmp/snap.out 2>&1; expect "ledger-snapshot runs as root with only four capabilities" "$?" 0
tail -3 /tmp/snap.out | sed 's/^/      /'
OUT=/srv/backups/magdurlar/ledger
expect "ledger directory mode" "$(stat -c %a "$OUT")" 2750
expect "ledger directory group" "$(stat -c %G "$OUT")" opuser
for f in "$OUT"/ledger-2*.json "$OUT"/journal-2*.jsonl "$OUT/status.json"; do expect "$(basename "$f") is 640 group opuser" "$(stat -c '%a %G' "$f")" "640 opuser"; done
expect "the backup directory itself is 2750 root:opuser" "$(stat -c '%a %U:%G' /srv/backups/magdurlar)" "2750 root:opuser"
expect "operator can read the snapshot (unprivileged Kopia can)" "$(succeeds as_op cat "$OUT/ledger-latest.json")" yes
expect "operator can list the directory" "$(succeeds as_op ls "$OUT")" yes
expect "operator cannot write into the backup directory" "$(succeeds as_op touch "$OUT/x")" no
expect "operator cannot delete a snapshot" "$(succeeds as_op rm -f "$OUT/ledger-latest.json")" no
expect "operator cannot replace a snapshot" "$(succeeds as_op sh -c "echo x > $OUT/ledger-latest.json")" no
expect "an unrelated user cannot list the backup directory" "$(succeeds as_other ls /srv/backups/magdurlar)" no
expect "an unrelated user cannot read a snapshot" "$(succeeds as_other cat "$OUT/ledger-latest.json")" no
expect "no lock or temp debris in the readable tree" "$(find /srv/backups/magdurlar -name '.lock*' | wc -l | tr -d ' ')" 0
expect "state directory stays root-only" "$(stat -c '%a %U' /var/lib/magdurlar-ops)" "700 root"
# Without BACKUP_GROUP the same run is owner-only.
rm -rf /srv/backups/magdurlar/ledger; (unset BACKUP_GROUP; bash /opt/magdurlar-ops/current/infrastructure/backup/ledger-snapshot.sh >/dev/null 2>&1)
expect "without BACKUP_GROUP the output is owner-only" "$(stat -L -c '%a' "$OUT/ledger-latest.json")" 600
expect "and the operator cannot read it" "$(succeeds as_op cat "$OUT/ledger-latest.json")" no
rm -rf /srv/backups/magdurlar/ledger

echo "== running a script by hand through the verified wrapper"
rm -rf /srv/backups/magdurlar/ledger
magdurlar-release run ledger-snapshot.sh >/tmp/run.out 2>&1; expect "magdurlar-release run ledger-snapshot.sh works" "$?" 0
expect "and produces group-readable output" "$(stat -L -c '%a %G' "$OUT/ledger-latest.json")" "640 opuser"
expect "a path is refused" "$(succeeds magdurlar-release run ../../bin/sh)" no
expect "lib.sh cannot be run" "$(succeeds magdurlar-release run lib.sh)" no
expect "an unknown script is refused" "$(succeeds magdurlar-release run nothing.sh)" no
rm -rf /srv/backups/magdurlar/ledger

echo "== root refuses an operator-owned or group-writable backup directory (no symlink planting)"
chown opuser /srv/backups/magdurlar
out=$(bash /opt/magdurlar-ops/current/infrastructure/backup/ledger-snapshot.sh 2>&1); rc=$?
expect "ledger-snapshot refuses an operator-owned BACKUP_DIR" "$rc" 2
case "$out" in *"owned by root"*) ok "the message says why" ;; *) bad "unexpected message: $out" ;; esac
chown root /srv/backups/magdurlar; chmod 2770 /srv/backups/magdurlar
bash /opt/magdurlar-ops/current/infrastructure/backup/ledger-snapshot.sh >/dev/null 2>&1; expect "ledger-snapshot refuses a group-writable BACKUP_DIR" "$?" 2
chmod 2750 /srv/backups/magdurlar

echo "== the unit files"
printf "[Unit]\nDescription=stand-in for the host Docker unit\n[Service]\nExecStart=/bin/true\n" >/etc/systemd/system/docker.service
UNITS=$(ls /etc/systemd/system/magdurlar-*.service /etc/systemd/system/magdurlar-*.timer)
v=$(systemd-analyze verify $UNITS 2>&1); echo "$v" | sed 's/^/      /'
expect "systemd-analyze verify reports no error for the units" "$(grep -ci 'error\|failed\|not executable\|No such' <<<"$v" | tr -d ' ')" 0
for u in backup ledger-snapshot ops-status; do
  grep -q '^User=root' /etc/systemd/system/magdurlar-$u.service && ok "$u runs as root explicitly" || bad "$u user"
  grep -q 'ExecStartPre=/usr/local/sbin/magdurlar-release verify' /etc/systemd/system/magdurlar-$u.service && ok "$u verifies the installation first" || bad "$u has no verify step"
  grep -q '/srv/magdurlar-games' /etc/systemd/system/magdurlar-$u.service && bad "$u references the operator-writable checkout" || ok "$u never references the operator-writable checkout"
  grep -q 'magdurlar-ops:\|docker' /etc/systemd/system/magdurlar-$u.service | grep -q group && bad "$u mentions docker group" || true
done
cal=$(systemd-analyze calendar '*-*-* 02:30:00' '*:0/15' '*:0/5' 2>&1)
grep -q 'Normalized form: \*-\*-\* 02:30:00' <<<"$cal" && ok "backup timer fires daily at 02:30" || bad "backup calendar: $cal"
grep -q 'OnCalendar=\*-\*-\* 02:30:00' /etc/systemd/system/magdurlar-backup.timer && ok "backup.timer is daily 02:30" || bad "backup.timer schedule"
grep -q 'OnCalendar=\*:0/15' /etc/systemd/system/magdurlar-ledger-snapshot.timer && ok "ledger snapshot timer is every 15 minutes" || bad "snapshot timer"
grep -q 'OnCalendar=\*:0/5' /etc/systemd/system/magdurlar-ops-status.timer && ok "ops-status timer is every 5 minutes" || bad "status timer"
systemd-analyze security --offline=true /etc/systemd/system/magdurlar-backup.service 2>&1 | tail -1 | sed 's/^/      /' || true
expect "no timer is enabled by activation" "$(ls /etc/systemd/system/timers.target.wants 2>/dev/null | grep -c magdurlar | tr -d ' ')" 0

echo
if ((FAILS > 0)); then echo "PERMISSION REHEARSAL FAILED ($FAILS)"; exit 1; fi
echo "PERMISSION REHEARSAL PASSED"
