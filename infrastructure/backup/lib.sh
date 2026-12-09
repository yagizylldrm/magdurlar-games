# shellcheck shell=bash
# Shared helpers for the backup, verification and restore scripts (sourced, never executed).
# Works with bash 3.2+ (macOS) and bash 5 (Linux). Prints no secret: environment values are never echoed, and
# commands that receive passwords get them from the container's own environment, not the command line.

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
LEDGER_CLI="bun apps/api/src/privacy/ledger-cli.ts"
JOURNAL_PATH=/var/lib/magdurlar/ledger/deletions.jsonl

# BACKUP_COMPOSE: the compose command (word-split), e.g. "docker compose -p magdurlar --env-file .env".
# Default is the production project from the repository directory.
compose() {
  local -a cmd
  # shellcheck disable=SC2206
  cmd=(${BACKUP_COMPOSE:-docker compose})
  (cd "$REPO_ROOT" && "${cmd[@]}" "$@")
}

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { log "ERROR: $*"; exit "${2:-1}"; }
now_iso() { date -u +%Y-%m-%dT%H:%M:%SZ; }
stamp() { date -u +%Y%m%dT%H%M%SZ; }

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'; else shasum -a 256 "$1" | awk '{print $1}'; fi
}
mode_of() {
  if [[ "$(uname -s)" == Darwin ]]; then stat -f %Lp "$1"; else stat -c %a "$1"; fi
}
size_of() {
  if [[ "$(uname -s)" == Darwin ]]; then stat -f %z "$1"; else stat -c %s "$1"; fi
}
# Seconds since the epoch for an ISO-8601 UTC time (GNU date or BSD date).
epoch_of() {
  if date -u -d "$1" +%s >/dev/null 2>&1; then date -u -d "$1" +%s; else date -u -j -f %Y-%m-%dT%H:%M:%SZ "$1" +%s; fi
}
json_str() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

# Run the ledger tool inside the api image (the running container when there is one, a one-off otherwise).
api_cli() {
  if [[ -n "$(compose ps --status running -q api 2>/dev/null)" ]]; then
    compose exec -T api "$@"
  else
    compose run --rm --no-deps -T api "$@"
  fi
}
ledger_cli() {
  # shellcheck disable=SC2086
  api_cli $LEDGER_CLI "$@"
}

# psql / pg_restore inside the postgres container, credentials from that container's own environment.
pg_sh() { compose exec -T postgres sh -c "$1"; }

require_backup_dir() {
  [[ -n "${BACKUP_DIR:-}" ]] || die "set BACKUP_DIR (or pass --dir) to an absolute path outside the repository" 2
  [[ "$BACKUP_DIR" == /* ]] || die "BACKUP_DIR must be an absolute path" 2
  case "$BACKUP_DIR/" in "$REPO_ROOT"/*) die "BACKUP_DIR must not be inside the repository" 2 ;; esac
  (umask 077 && mkdir -p "$BACKUP_DIR")
  chmod 700 "$BACKUP_DIR"
}

# One backup at a time. mkdir is atomic; a lock whose process is gone is taken over, and says so.
acquire_lock() {
  local lock="$BACKUP_DIR/.lock" holder
  if ! mkdir "$lock" 2>/dev/null; then
    holder=$(cat "$lock/pid" 2>/dev/null || true)
    if [[ -z "$holder" ]]; then
      # The owner may be between mkdir and writing its pid: wait, and never take over a lock without a pid.
      for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; holder=$(cat "$lock/pid" 2>/dev/null || true); [[ -n "$holder" ]] && break; done
      [[ -n "$holder" ]] || die "the lock has no owner pid; if no backup or restore is running, remove $lock by hand" 75
    fi
    if [[ -n "$holder" ]] && kill -0 "$holder" 2>/dev/null; then
      die "another backup or restore is running (pid $holder)" 75
    fi
    log "taking over a stale lock (pid ${holder:-unknown} is gone)"
    # rename is atomic: of two processes that both see the stale lock, only one gets to remove it
    mv "$lock" "$lock.stale.$$" 2>/dev/null || die "another process took over the stale lock first" 75
    rm -rf "$lock.stale.$$"
    mkdir "$lock" || die "cannot take the lock" 75
  fi
  echo $$ >"$lock/pid"
  LOCK_HELD="$lock"
}
release_lock() { if [[ -n "${LOCK_HELD:-}" ]]; then rm -rf "$LOCK_HELD"; LOCK_HELD=""; fi; }

# Free space check: at least MIN_FREE_MB (default 2048) and twice the last dump.
assert_space() {
  local free_kb last=0 need_mb=${MIN_FREE_MB:-2048}
  free_kb=$(df -Pk "$BACKUP_DIR" | awk 'NR == 2 { print $4 }')
  [[ "$free_kb" =~ ^[0-9]+$ ]] || die "cannot read free space of $BACKUP_DIR"
  if [[ -f "$BACKUP_DIR/status.json" ]]; then
    last=$(sed -n 's/.*"dumpBytes": *\([0-9]*\).*/\1/p' "$BACKUP_DIR/status.json" | head -1)
    last=${last:-0}
  fi
  ((free_kb / 1024 >= need_mb)) || die "only $((free_kb / 1024)) MiB free in $BACKUP_DIR (need $need_mb)"
  ((free_kb * 1024 >= last * 2)) || die "free space is below twice the previous dump size"
}

# The newest finished backup directory (backup-YYYY...), or empty.
latest_backup() { ls -1d "$BACKUP_DIR"/backup-* 2>/dev/null | sort | tail -1; }
