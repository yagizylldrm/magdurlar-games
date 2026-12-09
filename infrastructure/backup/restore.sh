#!/usr/bin/env bash
# Restore a backup into the production compose project, then reconcile the deletion ledger. DESTRUCTIVE: the
# live database is dropped and replaced. The API stays closed (RESTORE_PENDING marker, and no restart by this
# script) until the ledger has been replayed. Read docs/phase6/BACKUP-RUNBOOK.md first, and rehearse with
# rehearse-restore.sh.
#
#   infrastructure/backup/restore.sh <backup-dir> --confirm-replace-database \
#       [--ledger <newer ledger.json>] [--journal <newer journal.jsonl>] \
#       (--holds-register <register.json> | --no-holds-register) \
#       [--covers-until <ISO time of the failure>] [--max-age-hours N] [--accept-stale] [--acknowledge-held]
#
# Deletions made after the backup come from, in this order of preference: the live database and journal (read
# before anything is replaced), then --ledger/--journal (the newest off-host copies, e.g. BACKUP_DIR/ledger/).
# With neither, the restore is refused unless --accept-stale says the backup's own, older ledger is all there is.
#
# Exit: 0 reconciled; 3 held accounts came back (decide, then rerun reconcile with --acknowledge-held);
# 4 a ledger source was refused (nothing reconciled; API stays closed); 1 failed; 2 usage.
set -Eeuo pipefail
umask 077
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

DIR=${1:-}
[[ -n "$DIR" && -d "$DIR" ]] || die "usage: restore.sh <backup-dir> --confirm-replace-database [options]" 2
shift
CONFIRM=0 REGISTER="" NO_REGISTER=0 NEWER_LEDGER="" NEWER_JOURNAL="" COVERS="" MAXAGE="" STALE=0 ACK=0
while (($#)); do
  case "$1" in
    --confirm-replace-database) CONFIRM=1; shift ;;
    --holds-register) REGISTER=$2; shift 2 ;;
    --no-holds-register) NO_REGISTER=1; shift ;;
    --ledger) NEWER_LEDGER=$2; shift 2 ;;
    --journal) NEWER_JOURNAL=$2; shift 2 ;;
    --covers-until) COVERS=$2; shift 2 ;;
    --max-age-hours) MAXAGE=$2; shift 2 ;;
    --accept-stale) STALE=1; shift ;;
    --acknowledge-held) ACK=1; shift ;;
    *) die "unknown option $1" 2 ;;
  esac
done
# Current legal holds come from the operator's independent case register and are applied BEFORE any account is
# erased again. Going without one must be said out loud.
if [[ -z "$REGISTER" && $NO_REGISTER == 0 ]]; then
  die "pass --holds-register <register.json> (your own case register of current legal holds, applied before any erasure) or --no-holds-register to state there is none" 2
fi
[[ -z "$REGISTER" || $NO_REGISTER == 0 ]] || die "--holds-register and --no-holds-register exclude each other" 2
[[ -z "$REGISTER" || -f "$REGISTER" ]] || die "hold register not found: $REGISTER" 2
((CONFIRM)) || die "refusing: this replaces the live database. Pass --confirm-replace-database" 2
BACKUP_DIR=${BACKUP_DIR:-$(dirname "$DIR")}
require_backup_dir
acquire_lock
WORK=$(mktemp -d "$BACKUP_DIR/.restore-XXXXXX")
trap 'rm -rf "$WORK"; release_lock' EXIT

log "1/9 verifying the backup"
"$(dirname "$0")/verify-backup.sh" "$DIR" || die "the backup does not verify; nothing was changed" 3

log "2/9 collecting ledger sources (before anything is replaced)"
LIVE=""
RESUMING=0
STATE=$(restore_state)
[[ "$STATE" != unknown ]] || die "could not tell whether an earlier restore is unreconciled (the Compose probe failed); nothing was changed. Fix Docker access and retry" 1
if [[ "$STATE" == pending ]]; then
  # An earlier restore replaced the database and was not reconciled. What is in it now is a partly reconciled
  # old database, not a record of the present: exporting it would manufacture a fresh-looking source.
  RESUMING=1
  log "an earlier restore is unreconciled (RESTORE_PENDING): the current database is NOT used as a ledger source"
elif ledger_cli export >"$WORK/live-ledger.json" 2>"$WORK/live.err" && [[ -s "$WORK/live-ledger.json" ]]; then
  LIVE="$WORK/live-ledger.json"; log "live ledger exported"
else
  log "the live database/ledger could not be read (a lost database is expected here)"
fi
if [[ -n "$NEWER_LEDGER" ]]; then ledger_cli verify - <"$NEWER_LEDGER" >"$WORK/newer-ledger.info" || die "--ledger does not verify; nothing was changed" 4; fi
if [[ -z "$LIVE" && -z "$NEWER_LEDGER" && -z "$NEWER_JOURNAL" && $STALE == 0 ]]; then
  die "no source newer than the backup: pass --ledger (and/or --journal) with the newest off-host copies, or --accept-stale to accept losing deletions made after the backup" 4
fi
JOURNAL_CHECKPOINT=""
if [[ -n "$NEWER_JOURNAL" ]]; then
  ledger_cli verify-journal - <"$NEWER_JOURNAL" >"$WORK/newer-journal.info" || die "--journal does not verify; nothing was changed" 4
  JOURNAL_CHECKPOINT=$(json_field checkpoint "$WORK/newer-journal.info")
fi
# Freshness is judged BEFORE anything is replaced: a stale or too-early source must not cost the live database.
if [[ -z "$LIVE" && $STALE == 0 ]]; then
  BACKUP_LEDGER_AT=$(ledger_cli verify - <"$DIR/ledger.json" | sed -n 's/.*"exportedAt":"\([^"]*\)".*/\1/p')
  pre=(check-sources - --newer-than "$BACKUP_LEDGER_AT")
  [[ -z "$JOURNAL_CHECKPOINT" ]] || pre+=(--extra-checkpoint "$JOURNAL_CHECKPOINT")
  [[ -z "$COVERS" ]] || pre+=(--covers-until "$COVERS")
  [[ -z "$MAXAGE" ]] || pre+=(--max-age-hours "$MAXAGE")
  src=${NEWER_LEDGER:-$DIR/ledger.json}
  ledger_cli "${pre[@]}" <"$src" >/dev/null || die "the ledger sources are not newer or fresh enough; nothing was changed" 4
fi

if [[ -n "$REGISTER" ]]; then
  ledger_cli check-holds - <"$REGISTER" >/dev/null || die "the hold register is not valid; nothing was changed" 4
fi

log "3/9 stopping the API"
compose stop api

log "4/9 safety copy of the current database and ledger (if readable)"
SAFE="$BACKUP_DIR/pre-restore-$(stamp)"
mkdir "$SAFE"; harden "$SAFE"
if pg_sh 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' >"$SAFE/database.dump" 2>/dev/null && [[ -s "$SAFE/database.dump" ]]; then
  log "current database saved in $(basename "$SAFE")"
else
  rm -f "$SAFE/database.dump"; log "no readable current database to save"
fi
[[ -z "$LIVE" ]] || cp "$LIVE" "$SAFE/ledger.json"
api_cli cat "$JOURNAL_PATH" >"$SAFE/ledger-journal.jsonl" 2>/dev/null || rm -f "$SAFE/ledger-journal.jsonl"
harden "$SAFE"/* 2>/dev/null || true

log "5/9 closing the site for the restore (RESTORE_PENDING marker)"
ledger_cli mark-restore-pending "restore of $(basename "$DIR")" >/dev/null
# The backup's own journal copy can hold a deletion made between its ledger export and its journal copy.
ledger_cli import-journal - <"$DIR/ledger-journal.jsonl" >/dev/null || die "importing the backup's journal failed; the API stays closed" 4
[[ -z "$NEWER_JOURNAL" ]] || ledger_cli import-journal - <"$NEWER_JOURNAL" >/dev/null || die "importing --journal failed; the API stays closed" 4

log "6/9 replacing the database"
pg_sh 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$POSTGRES_DB\" WITH (FORCE)" -c "CREATE DATABASE \"$POSTGRES_DB\""' >/dev/null
pg_sh 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' <"$DIR/database.dump"

log "7/9 applying migrations newer than the backup"
compose run --rm --no-deps migrate >/dev/null

log "8/9 expiring every restored session (so nobody is silently signed back in)"
pg_sh 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "UPDATE session SET \"expiresAt\" = now() AT TIME ZONE '"'"'utc'"'"'"' >/dev/null

log "9/9 reconciling the deletion ledger"
# Oldest source first; each run only adds. Freshness is demanded of the last (newest) one only.
SOURCES=("$DIR/ledger.json")
[[ -z "$NEWER_LEDGER" ]] || SOURCES+=("$NEWER_LEDGER")
[[ -z "$LIVE" ]] || SOURCES+=("$LIVE")
# Legal holds from EVERY source first: a deletion run by an older source must not erase an account that a newer
# source holds, because erased evidence cannot be brought back by restoring the hold afterwards.
for src in "${SOURCES[@]}"; do
  ledger_cli reconcile - --holds-only <"$src" >/dev/null || die "restoring legal holds from a source failed; the API stays closed" 4
done
if [[ -n "$REGISTER" ]]; then
  # The register is the current truth: applied after the (older) holds in the files and before anything is erased.
  out=$(ledger_cli apply-holds - <"$REGISTER") || die "applying the hold register failed; the API stays closed" 4
  log "hold register applied: $out"
else
  log "WARNING: no hold register was given; holds placed or lifted since the newest ledger file are NOT reflected"
fi
STATUS=0
LAST=$((${#SOURCES[@]} - 1))
for i in "${!SOURCES[@]}"; do
  args=(reconcile -)
  if ((i < LAST)); then args+=(--accept-stale --keep-marker --acknowledge-held); else
    [[ -z "$COVERS" ]] || args+=(--covers-until "$COVERS")
    [[ -z "$MAXAGE" ]] || args+=(--max-age-hours "$MAXAGE")
    [[ -z "$JOURNAL_CHECKPOINT" ]] || args+=(--extra-checkpoint "$JOURNAL_CHECKPOINT")
    ((STALE)) && args+=(--accept-stale)
    ((ACK)) && args+=(--acknowledge-held)
  fi
  set +e
  out=$(ledger_cli "${args[@]}" <"${SOURCES[$i]}")
  code=$?
  set -e
  log "ledger source $((i + 1))/${#SOURCES[@]}: exit $code $out"
  if ((code == 4)); then die "a ledger source was refused; the database is restored but NOT reconciled and the API stays closed" 4; fi
  if ((code != 0 && code != 3)); then die "reconciliation failed (exit $code); the API stays closed"; fi
  STATUS=$code
done

if ((STATUS == 3)); then
  log "held accounts came back and were not erased. The API stays closed. Decide with counsel, then rerun the reconcile command with --acknowledge-held (BACKUP-RUNBOOK)."
  exit 3
fi
cat <<DONE
Restore finished and reconciled. The API has NOT been started.
Check:  docker compose run --rm --no-deps -T api $LEDGER_CLI status
Then:   docker compose up -d api      (registration follows your .env; in production it stays closed until launch approval)
Safety copy of the replaced database: $SAFE
DONE
