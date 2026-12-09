#!/usr/bin/env bash
# Read-only operational status for the production stack: API readiness, backup and ledger freshness, deletion
# journal, restore gate, migrations, restarts, registration state, disk use, and (optionally) the retention dry
# run. It changes nothing, calls only localhost and the local Docker socket, and prints no secret.
#
#   BACKUP_DIR=/srv/backups/magdurlar infrastructure/backup/ops-status.sh [--json] [--with-retention]
#
# Exit: 0 all OK; 1 warnings; 2 something critical. Meant for a systemd timer (a failed unit is visible with
# `systemctl --failed` and in the journal) and for running by hand. See docs/phase6/PRODUCTION-READINESS.md.
set -Eeuo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

JSON=0 RETENTION=0
while (($#)); do
  case "$1" in
    --json) JSON=1; shift ;;
    --with-retention) RETENTION=1; shift ;;
    --dir) BACKUP_DIR=$2; shift 2 ;;
    *) die "usage: ops-status.sh [--json] [--with-retention] [--dir DIR]" 2 ;;
  esac
done
PORT=${MG_HTTP_PORT:-8110}
EXPECT_REGISTRATION=${EXPECT_REGISTRATION:-closed}
BACKUP_WARN_H=${BACKUP_WARN_H:-30} BACKUP_CRIT_H=${BACKUP_CRIT_H:-54}
LEDGER_WARN_MIN=${LEDGER_WARN_MIN:-45} LEDGER_CRIT_MIN=${LEDGER_CRIT_MIN:-180}
DISK_WARN=${DISK_WARN:-80} DISK_CRIT=${DISK_CRIT:-90}
STATE_DIR=${STATE_DIR:-${BACKUP_DIR:+$BACKUP_DIR/.ops}}

WORST=0
declare -a ROWS=()
add() { # level(0|1|2) name detail
  local label=OK
  ((${1} == 1)) && label=WARN
  ((${1} == 2)) && label=CRIT
  ((${1} > WORST)) && WORST=$1
  ROWS+=("$label|$2|$3")
}
age_min() { echo $((($(date +%s) - $(epoch_of "$1")) / 60)); }

# 1. API readiness through the local nginx port (what the tunnel reaches).
if body=$(curl -fsS --max-time 4 "http://127.0.0.1:$PORT/api/health/ready" 2>/dev/null); then
  add 0 "api readiness" "$body"
else
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 "http://127.0.0.1:$PORT/api/health/ready" 2>/dev/null || true)
  add 2 "api readiness" "not ready (HTTP ${code:-none}); 503 with restore_pending, deleted_accounts_present, journal_damaged or journal_write_failed means the ledger gate is closed"
fi

# 2. Registration state against what the operator expects.
if cfg=$(curl -fsS --max-time 4 "http://127.0.0.1:$PORT/api/config" 2>/dev/null); then
  mode=$(sed -n 's/.*"registrationMode":"\([a-z]*\)".*/\1/p' <<<"$cfg")
  if [[ "$mode" == "$EXPECT_REGISTRATION" ]]; then add 0 "registration" "$mode"; else add 2 "registration" "is $mode, expected $EXPECT_REGISTRATION"; fi
else
  add 1 "registration" "unreadable"
fi

# 3. Containers: restarts and the migration job.
api_id=$(compose ps -q api 2>/dev/null || true)
if [[ -n "$api_id" ]]; then
  restarts=$(docker inspect -f '{{.RestartCount}}' "$api_id")
  if [[ -n "${STATE_DIR:-}" ]]; then
    (umask 077 && mkdir -p "$STATE_DIR")
    prev=$(cat "$STATE_DIR/api-restarts" 2>/dev/null || echo "$restarts")
    echo "$restarts" >"$STATE_DIR/api-restarts"
    if ((restarts > prev)); then add 1 "api restarts" "increased from $prev to $restarts since the last check"; else add 0 "api restarts" "count $restarts"; fi
  else
    add 0 "api restarts" "count $restarts (set BACKUP_DIR or STATE_DIR to watch for increases)"
  fi
else
  add 2 "api container" "not found"
fi
mig=$(docker inspect -f '{{.State.ExitCode}}' "$(compose ps -a -q migrate 2>/dev/null | head -1)" 2>/dev/null || echo unknown)
if [[ "$mig" == 0 ]]; then add 0 "migrate job" "last exit 0"; else add 2 "migrate job" "last exit $mig"; fi
failed=$(pg_sh 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -Atc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL"' 2>/dev/null | tr -d '\r' || echo "?")
if [[ "$failed" == 0 ]]; then add 0 "failed migrations" "none recorded"; else add 2 "failed migrations" "$failed (MIGRATION-RECOVERY.md)"; fi

# 4. Ledger: key, journal, restore marker, resurrected accounts.
if st=$(ledger_cli status 2>/dev/null); then
  keyok=$(grep -c '"keyConfigured":true' <<<"$st" || true)
  [[ "$keyok" == 1 ]] && add 0 "ledger key" "configured" || add 2 "ledger key" "DELETION_LEDGER_KEY is not set"
  grep -q '"restorePending":null' <<<"$st" && add 0 "restore marker" "none" || add 2 "restore marker" "restore is unreconciled: $(sed -n 's/.*"restorePending":\({[^}]*}\).*/\1/p' <<<"$st")"
  res=$(sed -n 's/.*"resurrected":\([0-9]*\).*/\1/p' <<<"$st")
  [[ "$res" == 0 ]] && add 0 "deleted accounts present" "0" || add 2 "deleted accounts present" "$res (a restored database; reconcile now)"
  if grep -q '"journalConfigured":false' <<<"$st"; then add 1 "deletion journal" "not configured"; else
    if grep -q '"invalid":0,"incompleteTail":false,"keyMismatch":false' <<<"$st"; then add 0 "deletion journal" "authentic"; else add 2 "deletion journal" "has lines that do not verify"; fi
    cp=$(sed -n 's/.*"checkpoint":"\([^"]*\)".*/\1/p' <<<"$st")
    if [[ -n "$cp" ]]; then
      m=$(age_min "$cp")
      if ((m > 150)); then add 1 "journal heartbeat" "last at $cp (${m} min ago; written hourly)"; else add 0 "journal heartbeat" "${m} min ago"; fi
    fi
  fi
else
  add 2 "ledger status" "could not read (database or ledger key unavailable)"
fi

# 5. Backup and ledger-snapshot freshness.
if [[ -n "${BACKUP_DIR:-}" && -f "$BACKUP_DIR/status.json" ]]; then
  res=$(sed -n 's/.*"result": *"\([^"]*\)".*/\1/p' "$BACKUP_DIR/status.json")
  last=$(sed -n 's/.*"lastSuccessAt": *"\([^"]*\)".*/\1/p' "$BACKUP_DIR/status.json")
  if [[ -z "$last" ]]; then add 2 "backup" "no successful backup recorded"; else
    h=$(($(age_min "$last") / 60))
    lvl=0; ((h >= BACKUP_WARN_H)) && lvl=1; ((h >= BACKUP_CRIT_H)) && lvl=2
    [[ "$res" == success ]] || lvl=$((lvl > 1 ? lvl : 1))
    add $lvl "backup" "last success ${h}h ago (last attempt: $res)"
  fi
else
  add 2 "backup" "no status file (BACKUP_DIR=${BACKUP_DIR:-unset})"
fi
if [[ -n "${BACKUP_DIR:-}" && -f "$BACKUP_DIR/ledger/status.json" ]]; then
  last=$(sed -n 's/.*"lastLedgerSnapshotAt": *"\([^"]*\)".*/\1/p' "$BACKUP_DIR/ledger/status.json")
  m=$(age_min "$last")
  lvl=0; ((m >= LEDGER_WARN_MIN)) && lvl=1; ((m >= LEDGER_CRIT_MIN)) && lvl=2
  add $lvl "ledger snapshot" "${m} min ago"
else
  add 1 "ledger snapshot" "none recorded (ledger-snapshot.sh)"
fi

# 6. Disk use: the backup directory's filesystem and Docker's.
check_disk() { # name path
  local use
  use=$(df -Pk "$2" 2>/dev/null | awk 'NR == 2 { gsub("%", "", $5); print $5 }')
  [[ -n "$use" ]] || { add 1 "disk $1" "cannot read $2"; return; }
  local lvl=0; ((use >= DISK_WARN)) && lvl=1; ((use >= DISK_CRIT)) && lvl=2
  add $lvl "disk $1" "${use}% used ($2)"
}
[[ -n "${BACKUP_DIR:-}" ]] && check_disk backups "$BACKUP_DIR"
check_disk docker "$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /)"

# 7. Retention dry run (opt-in: it reads counts from the database).
if ((RETENTION)); then
  if r=$(api_cli bun apps/api/src/retention/cli.ts 2>/dev/null); then
    add 0 "retention dry run" "ran; nothing executed ($(tr -d '\n ' <<<"$r" | cut -c1-160))"
  else
    add 1 "retention dry run" "failed to run"
  fi
fi

if ((JSON)); then
  printf '{"status": "%s", "checks": [' "$(case $WORST in 0) echo ok ;; 1) echo warn ;; *) echo crit ;; esac)"
  first=1
  for row in "${ROWS[@]}"; do
    IFS='|' read -r lvl name detail <<<"$row"
    [[ $first == 1 ]] || printf ', '
    first=0
    printf '{"level": "%s", "name": "%s", "detail": "%s"}' "$lvl" "$(json_str "$name")" "$(json_str "$detail")"
  done
  printf ']}\n'
else
  for row in "${ROWS[@]}"; do IFS='|' read -r lvl name detail <<<"$row"; printf '%-5s %-26s %s\n' "$lvl" "$name" "$detail"; done
  echo "overall: $(case $WORST in 0) echo OK ;; 1) echo WARNING ;; *) echo CRITICAL ;; esac)"
fi
exit "$WORST"
