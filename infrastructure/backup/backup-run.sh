#!/usr/bin/env bash
# What the daily timer runs: a backup, then a verification of exactly that backup (archive readable, checksums,
# permissions, freshness). Fails if either step fails. No secrets are printed.
set -Eeuo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
"$(dirname "$0")/backup.sh"
require_backup_dir
newest=$(ls -1d "$BACKUP_DIR"/backup-* 2>/dev/null | sort | tail -1 || true)
[[ -n "$newest" ]] || die "no backup directory found after the backup ran"
exec "$(dirname "$0")/verify-backup.sh" "$newest" --max-age-hours 2
