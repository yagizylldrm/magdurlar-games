#!/usr/bin/env bash
# Production backup: a consistent PostgreSQL custom-format dump, then a signed deletion-ledger snapshot and the
# journal (taken AFTER the dump, so every deletion the dump still contains is listed), checksums, a manifest,
# and an archive check. Nothing is deleted. Details: docs/phase6/BACKUP-RUNBOOK.md.
#
#   BACKUP_DIR=/srv/backups/magdurlar infrastructure/backup/backup.sh [--no-verify]
#
# Exit: 0 done; 1 failed; 2 usage; 3 archive check failed; 75 another run holds the lock.
set -Eeuo pipefail
umask 077
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

VERIFY=1
while (($#)); do
  case "$1" in
    --dir) BACKUP_DIR=$2; shift 2 ;;
    --no-verify) VERIFY=0; shift ;;
    *) die "usage: backup.sh [--dir DIR] [--no-verify]" 2 ;;
  esac
done
require_backup_dir

STEP="start"
STARTED=$(now_iso)
START_EPOCH=$(date +%s)
TMP=""
write_status() { # result, detail
  local last_success="" tmp
  last_success=$(sed -n 's/.*"lastSuccessAt": *"\([^"]*\)".*/\1/p' "$BACKUP_DIR/status.json" 2>/dev/null | head -1 || true)
  [[ "$1" == success ]] && last_success=$STARTED
  tmp=$(mktemp "$BACKUP_DIR/.status.XXXXXX")
  printf '{"result": "%s", "step": "%s", "lastAttemptAt": "%s", "lastSuccessAt": "%s", "latest": "%s", "dumpBytes": %s}\n' \
    "$1" "$STEP" "$STARTED" "${last_success}" "$(json_str "${2:-}")" "${DUMP_BYTES:-0}" >"$tmp"
  harden "$tmp"
  mv "$tmp" "$BACKUP_DIR/status.json"
}
on_exit() {
  local code=$?
  if [[ $code -ne 0 ]]; then
    # Only this run's own temporary directory is removed; finished backups are never touched.
    [[ -n "$TMP" && -d "$TMP" ]] && rm -rf "$TMP"
    write_status failure "" 2>/dev/null || true
    log "FAILED at step '$STEP' (exit $code). No backup was added."
  fi
  release_lock
}
trap on_exit EXIT

STEP="lock"; acquire_lock
STEP="restore state"
case "$(restore_state)" in
  clear) ;;
  pending) die "an earlier restore is unreconciled (RESTORE_PENDING): not backing up a partly restored database" 1 ;;
  *) die "could not tell whether a restore is unreconciled (Compose probe failed)" 1 ;;
esac
STEP="preflight"; assert_space
[[ -n "$(compose ps --status running -q postgres)" ]] || die "postgres is not running"
# Leftovers of crashed runs (temporary directories are ours; finished backups are never listed here).
for stale in "$BACKUP_DIR"/.tmp-*; do
  [[ -d "$stale" ]] || continue
  if find "$stale" -maxdepth 0 -mmin +1440 | grep -q .; then log "removing an abandoned temporary directory from an earlier run: $(basename "$stale")"; rm -rf "$stale"; fi
done

NAME="backup-$(stamp)"
TMP="$BACKUP_DIR/.tmp-$NAME-$$"
mkdir "$TMP"; chmod 700 "$TMP"

STEP="database dump"
pg_sh 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' >"$TMP/database.dump"
[[ -s "$TMP/database.dump" ]] || die "the dump is empty"
DUMP_BYTES=$(size_of "$TMP/database.dump")

STEP="schema revision"
SCHEMA=$(pg_sh 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -Atc "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY finished_at DESC, migration_name DESC LIMIT 1"' | tr -d '\r')
FAILED_MIGRATIONS=$(pg_sh 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -Atc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL"' | tr -d '\r')
PG_VERSION=$(pg_sh 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -Atc "SHOW server_version"' | tr -d '\r')
WARNINGS=""
if [[ "${FAILED_MIGRATIONS:-0}" != "0" ]]; then WARNINGS="$WARNINGS\"a migration is recorded as failed\","; log "WARNING: a migration is recorded as failed"; fi

STEP="ledger snapshot"
ledger_cli export >"$TMP/ledger.json"
[[ -s "$TMP/ledger.json" ]] || die "the ledger snapshot is empty (is DELETION_LEDGER_KEY set?)"
LEDGER_INFO=$(ledger_cli verify - <"$TMP/ledger.json") || die "the ledger snapshot does not verify"

STEP="journal copy"
if api_cli test -f "$JOURNAL_PATH" 2>/dev/null; then
  api_cli cat "$JOURNAL_PATH" >"$TMP/ledger-journal.jsonl"
  JOURNAL_INFO=$(ledger_cli verify-journal - <"$TMP/ledger-journal.jsonl") || die "the journal does not verify"
else
  : >"$TMP/ledger-journal.jsonl"
  JOURNAL_INFO='{"ok":true,"entries":0,"absent":true}'
  WARNINGS="$WARNINGS\"no deletion journal exists yet\","
fi

STEP="checksums"
(cd "$TMP" && for f in database.dump ledger.json ledger-journal.jsonl; do printf '%s  %s\n' "$(sha256_of "$f")" "$f"; done >SHA256SUMS)

STEP="archive check"
TOC_LINES=0
if ((VERIFY)); then
  TOC=$(pg_sh 'pg_restore --list' <"$TMP/database.dump")
  TOC_LINES=$(grep -c . <<<"$TOC" || true)
  ((TOC_LINES > 10)) || { log "the dump's table of contents is unreadable or empty"; exit 3; }
  grep -q 'TABLE DATA public user ' <<<"$TOC" || { log "the dump has no data for the user table"; exit 3; }
fi

STEP="manifest"
RELEASE=$(git -C "$REPO_ROOT" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)
DIRTY=false
[[ -z "$(git -C "$REPO_ROOT" status --porcelain 2>/dev/null)" ]] || DIRTY=true
{
  printf '{\n  "format": 1,\n  "name": "%s",\n  "startedAt": "%s",\n  "finishedAt": "%s",\n' "$NAME" "$STARTED" "$(now_iso)"
  printf '  "release": {"commit": "%s", "workingTreeDirty": %s},\n' "$RELEASE" "$DIRTY"
  printf '  "database": {"postgresVersion": "%s", "schemaRevision": "%s", "failedMigrations": %s, "dumpFormat": "custom", "tocEntries": %s},\n' "$(json_str "$PG_VERSION")" "$(json_str "$SCHEMA")" "${FAILED_MIGRATIONS:-0}" "$TOC_LINES"
  printf '  "ledger": %s,\n  "journal": %s,\n' "$LEDGER_INFO" "$JOURNAL_INFO"
  printf '  "redis": "not included: it holds only rate-limit counters, which expire by themselves",\n'
  printf '  "verification": {"archiveReadable": %s, "restoreTested": false, "note": "readability is not a successful restore; run rehearse-restore.sh"},\n' "$([[ $VERIFY == 1 ]] && echo true || echo false)"
  printf '  "warnings": [%s],\n  "files": [\n' "${WARNINGS%,}"
  first=1
  for f in database.dump ledger.json ledger-journal.jsonl; do
    [[ $first == 1 ]] || printf ',\n'
    first=0
    printf '    {"name": "%s", "bytes": %s, "sha256": "%s"}' "$f" "$(size_of "$TMP/$f")" "$(sha256_of "$TMP/$f")"
  done
  printf '\n  ]\n}\n'
} >"$TMP/manifest.json"

STEP="finalize"
harden "$TMP"/*
mv "$TMP" "$BACKUP_DIR/$NAME"
TMP=""
harden "$BACKUP_DIR/$NAME"
STEP="done"
write_status success "$NAME"

SECS=$(($(date +%s) - START_EPOCH))
cat <<SUMMARY
Backup finished: $NAME (${SECS}s)
  location      $BACKUP_DIR/$NAME
  database      $DUMP_BYTES bytes, PostgreSQL $PG_VERSION, schema $SCHEMA
  ledger        $LEDGER_INFO
  journal       $JOURNAL_INFO
  archive check $([[ $VERIFY == 1 ]] && echo "readable ($TOC_LINES entries). This is NOT a restore test." || echo skipped)
  warnings      ${WARNINGS:-none}
  not included  .env and secrets, Redis (rate-limit counters only)
Copy this directory off the host, and the ledger files on their own, more often (BACKUP-RUNBOOK.md).
SUMMARY
