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
owner_of() {
  if [[ "$(uname -s)" == Darwin ]]; then stat -f %u "$1"; else stat -c %u "$1"; fi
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

# BACKUP_GROUP (optional): a group that may READ the backups, e.g. the operator's own group for an unprivileged
# Kopia run. Output is then directories 2750 and files 640 with that group; without it, 700 and 600 (owner only).
# Nobody but the owner can ever write. Other users get nothing in both cases.
if [[ -n "${BACKUP_GROUP:-}" ]]; then umask 027; else umask 077; fi
# (setgid on the directories: everything created inside inherits the group, even before harden runs)
dir_mode() { if [[ -n "${BACKUP_GROUP:-}" ]]; then echo 2750; else echo 700; fi; }
file_mode() { if [[ -n "${BACKUP_GROUP:-}" ]]; then echo 640; else echo 600; fi; }
# harden <path>...: set the intended mode (and group) on files and directories we created.
harden() {
  local p
  for p in "$@"; do
    [[ -e "$p" && ! -L "$p" ]] || continue
    # group first: changing the group can clear the setgid bit that chmod sets
    if [[ -n "${BACKUP_GROUP:-}" ]]; then chgrp "$BACKUP_GROUP" "$p"; fi
    if [[ -d "$p" ]]; then chmod "$(dir_mode)" "$p"; else chmod "$(file_mode)" "$p"; fi
  done
}

require_backup_dir() {
  [[ -n "${BACKUP_DIR:-}" ]] || die "set BACKUP_DIR (or pass --dir) to an absolute path outside the repository" 2
  [[ "$BACKUP_DIR" == /* ]] || die "BACKUP_DIR must be an absolute path" 2
  case "$BACKUP_DIR/" in "$REPO_ROOT"/*) die "BACKUP_DIR must not be inside the repository" 2 ;; esac
  if [[ -n "${BACKUP_GROUP:-}" ]]; then getent group "$BACKUP_GROUP" >/dev/null 2>&1 || die "BACKUP_GROUP $BACKUP_GROUP is not a group on this host" 2; fi
  if [[ "$(id -u)" == 0 ]]; then
    # root writes here: a directory an unprivileged user can write to would let them plant symlinks that root follows.
    [[ -d "$BACKUP_DIR" && ! -L "$BACKUP_DIR" ]] || die "BACKUP_DIR must be an existing directory, not a symlink (create it root-owned: docs/phase6/PRODUCTION-INSTALL.md)" 2
    [[ "$(owner_of "$BACKUP_DIR")" == 0 ]] || die "BACKUP_DIR must be owned by root when run as root (an operator-owned directory lets that user redirect root's writes); see docs/phase6/PRODUCTION-INSTALL.md" 2
    case "$(mode_of "$BACKUP_DIR")" in *[2367][0-7] | *[0-7][2367]) die "BACKUP_DIR is writable by group or others" 2 ;; esac
  else
    (umask 077 && mkdir -p "$BACKUP_DIR")
  fi
  harden "$BACKUP_DIR"
}

# Identity of a process: its pid and start time, so a reused pid does not look like the old owner.
proc_id() { printf '%s|%s' "$1" "$(ps -o lstart= -p "$1" 2>/dev/null | sed 's/^ *//; s/ *$//')"; }
proc_alive() { [[ -n "$1" && "$(proc_id "${1%%|*}")" == "$1" ]]; }

# One backup at a time. mkdir is atomic. A lock whose owner is gone is taken over, and says so; takeovers are
# serialised by a second mkdir lock and re-checked under it, so two processes that saw the same dead owner cannot
# both proceed or remove each other's new lock.
acquire_lock() {
  # LOCK_DIR (default BACKUP_DIR): where the lock lives. Under root, keep it OUT of the group-readable backup tree.
  local lock="${LOCK_DIR:-$BACKUP_DIR}/.lock" gate="${LOCK_DIR:-$BACKUP_DIR}/.lock.takeover" holder holder2
  if ! mkdir "$lock" 2>/dev/null; then
    holder=$(cat "$lock/pid" 2>/dev/null || true)
    if [[ -z "$holder" ]]; then
      # The owner may be between mkdir and writing its pid: wait, and never take over a lock without a pid.
      for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; holder=$(cat "$lock/pid" 2>/dev/null || true); [[ -n "$holder" ]] && break; done
      [[ -n "$holder" ]] || die "the lock has no owner pid; if no backup or restore is running, remove $lock by hand" 75
    fi
    if proc_alive "$holder"; then
      die "another backup or restore is running (pid ${holder%%|*})" 75
    fi
    mkdir "$gate" 2>/dev/null || die "another process is taking over the stale lock; try again (if none is, remove $gate by hand)" 75
    GATE_HELD="$gate"
    holder2=$(cat "$lock/pid" 2>/dev/null || true)
    if [[ "$holder2" != "$holder" ]]; then
      rmdir "$gate"; GATE_HELD=""
      die "the lock changed hands while it was being taken over; try again" 75
    fi
    log "taking over a stale lock (pid ${holder%%|*} is gone)"
    rm -rf "$lock"
    mkdir "$lock" || { rmdir "$gate"; GATE_HELD=""; die "cannot take the lock" 75; }
    proc_id $$ >"$lock/pid"
    LOCK_HELD="$lock"
    rmdir "$gate"; GATE_HELD=""
    return 0
  fi
  proc_id $$ >"$lock/pid"
  LOCK_HELD="$lock"
}
release_lock() {
  if [[ -n "${GATE_HELD:-}" ]]; then rmdir "$GATE_HELD" 2>/dev/null || true; GATE_HELD=""; fi
  if [[ -n "${LOCK_HELD:-}" ]]; then rm -rf "$LOCK_HELD"; LOCK_HELD=""; fi
}

# clear | pending | unknown (the probe itself failed: never treat that as clear).
restore_state() {
  local out
  out=$(api_cli sh -c 'if [ -e "$(dirname "$1")/RESTORE_PENDING" ]; then echo pending; else echo clear; fi' sh "$JOURNAL_PATH" 2>/dev/null | tr -d '\r\n ') || out=""
  case "$out" in pending | clear) echo "$out" ;; *) echo unknown ;; esac
}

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

# json_field <name> <file>: a top-level string field of a one-line JSON file, or empty.
json_field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p" "$2" | head -1; }
