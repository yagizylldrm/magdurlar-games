#!/usr/bin/env bash
# Checks a finished backup directory without changing anything: permissions, checksums, manifest, that the
# dump can be read by pg_restore, that the ledger snapshot and the journal authenticate with the current
# DELETION_LEDGER_KEY, and how old the backup is. Readability is NOT a restore test (rehearse-restore.sh is).
#
#   infrastructure/backup/verify-backup.sh /srv/backups/magdurlar/backup-20261210T020000Z [--max-age-hours 36]
#
# Exit: 0 all checks passed; 3 a check failed; 2 usage.
set -Eeuo pipefail
umask 077
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

DIR=${1:-}
[[ -n "$DIR" && -d "$DIR" ]] || die "usage: verify-backup.sh <backup-dir> [--max-age-hours N]" 2
shift
MAX_AGE_H=0
while (($#)); do
  case "$1" in
    --max-age-hours) MAX_AGE_H=$2; shift 2 ;;
    *) die "unknown option $1" 2 ;;
  esac
done

FAILS=0
ok() { printf 'ok    %s\n' "$*"; }
bad() { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }

for f in manifest.json SHA256SUMS database.dump ledger.json ledger-journal.jsonl; do
  [[ -f "$DIR/$f" ]] && ok "$f present" || bad "$f missing"
done
((FAILS == 0)) || { echo "RESULT: FAILED ($FAILS)"; exit 3; }

# Permissions: nobody but the owner may write, others get nothing; the group (BACKUP_GROUP) may read, if set.
for p in "$DIR" "$DIR"/*; do
  m=$(mode_of "$p")
  other=${m: -1} group=${m: -2:1}
  if [[ "$other" != 0 ]]; then bad "$(basename "$p") has mode $m (others have access)"; continue; fi
  if [[ -z "${BACKUP_GROUP:-}" && "$group" != 0 ]]; then bad "$(basename "$p") has mode $m (expected owner-only)"; continue; fi
  case "$group" in 0 | 4 | 5) ;; *) bad "$(basename "$p") has mode $m (group may not write)" ;; esac
done
((FAILS == 0)) && ok "permissions: owner-only${BACKUP_GROUP:+, group read}"

# Checksums.
(cd "$DIR" && while read -r want name; do
  got=$(sha256_of "$name")
  if [[ "$got" == "$want" ]]; then echo "ok    checksum $name"; else echo "FAIL  checksum $name differs"; exit 1; fi
done <SHA256SUMS) || FAILS=$((FAILS + 1))
# The manifest names the same hashes.
for f in database.dump ledger.json ledger-journal.jsonl; do
  grep -q "\"sha256\": \"$(sha256_of "$DIR/$f")\"" "$DIR/manifest.json" && ok "manifest lists $f with its hash" || bad "manifest does not match $f"
done

# The dump can be read (table of contents), and holds the user table.
if [[ -n "$(compose ps --status running -q postgres 2>/dev/null)" ]]; then
  TOC=$(pg_sh 'pg_restore --list' <"$DIR/database.dump" 2>/dev/null || true)
  if grep -q 'TABLE DATA public user ' <<<"$TOC"; then ok "pg_restore can read the dump ($(grep -c . <<<"$TOC") entries); this is not a restore test"; else bad "pg_restore cannot read the dump"; fi
else
  bad "postgres is not running, so pg_restore could not read the dump"
fi

# Ledger and journal with the key that is configured now.
if out=$(ledger_cli verify - <"$DIR/ledger.json" 2>&1); then ok "ledger snapshot authentic: $out"; else bad "ledger snapshot: $out"; fi
if out=$(ledger_cli verify-journal - <"$DIR/ledger-journal.jsonl" 2>&1); then ok "journal authentic: $out"; else bad "journal: $out"; fi

# Age.
if ((MAX_AGE_H > 0)); then
  finished=$(sed -n 's/.*"finishedAt": *"\([^"]*\)".*/\1/p' "$DIR/manifest.json" | head -1)
  age_h=$((($(date +%s) - $(epoch_of "$finished")) / 3600))
  ((age_h <= MAX_AGE_H)) && ok "finished ${age_h}h ago" || bad "finished ${age_h}h ago (limit ${MAX_AGE_H}h)"
fi
if grep -q '"warnings": \[\]' "$DIR/manifest.json"; then ok "no warnings recorded"; else echo "note  warnings recorded: $(sed -n 's/.*"warnings": \(\[.*\]\).*/\1/p' "$DIR/manifest.json")"; fi

if ((FAILS > 0)); then echo "RESULT: FAILED ($FAILS)"; exit 3; fi
echo "RESULT: PASSED (archive and ledger check only; run rehearse-restore.sh for a restore test)"
