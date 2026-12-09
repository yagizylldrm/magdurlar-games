#!/usr/bin/env bash
# Frequent, small, independent copy of the deletion ledger (signed snapshot with the legal holds, and the
# journal). It is what lets a restore of an OLD database still reconcile deletions made long after that
# backup. Run it every 15 minutes (systemd example in docs/phase6/) and copy BACKUP_DIR/ledger off the host.
#
#   BACKUP_DIR=/srv/backups/magdurlar infrastructure/backup/ledger-snapshot.sh [--keep 192]
#
# --keep N prunes older snapshots of THIS script (never anything else). The newest snapshot already lists every
# earlier deletion, so older ones add nothing to a restore. Default: keep 192 (two days at 15 minutes).
set -Eeuo pipefail
umask 077
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
KEEP=192
while (($#)); do
  case "$1" in
    --dir) BACKUP_DIR=$2; shift 2 ;;
    --keep) KEEP=$2; shift 2 ;;
    *) die "usage: ledger-snapshot.sh [--dir DIR] [--keep N]" 2 ;;
  esac
done
require_backup_dir
OUT="$BACKUP_DIR/ledger"
(umask 077 && mkdir -p "$OUT") && harden "$OUT"
case "$(restore_state)" in
  clear) ;;
  pending) log "an earlier restore is unreconciled (RESTORE_PENDING): no snapshot is taken, it would sign a partly restored database"; exit 0 ;;
  *) die "could not tell whether a restore is unreconciled (Compose probe failed)" 1 ;;
esac
TS=$(stamp)
TMP=$(mktemp -d "$OUT/.tmp-XXXXXX")
trap 'rm -rf "$TMP"' EXIT
ledger_cli export >"$TMP/ledger.json"
[[ -s "$TMP/ledger.json" ]] || die "the ledger snapshot is empty"
ledger_cli verify - <"$TMP/ledger.json" >/dev/null || die "the snapshot does not verify"
if api_cli test -f "$JOURNAL_PATH" 2>/dev/null; then
  api_cli cat "$JOURNAL_PATH" >"$TMP/journal.jsonl"
  ledger_cli verify-journal - <"$TMP/journal.jsonl" >/dev/null || die "the journal does not verify"
else
  : >"$TMP/journal.jsonl"
fi
harden "$TMP"/*
mv "$TMP/ledger.json" "$OUT/ledger-$TS.json"
mv "$TMP/journal.jsonl" "$OUT/journal-$TS.jsonl"
ln -sf "ledger-$TS.json" "$OUT/ledger-latest.json"
ln -sf "journal-$TS.jsonl" "$OUT/journal-latest.jsonl"
printf '{"lastLedgerSnapshotAt": "%s", "file": "ledger-%s.json"}\n' "$(now_iso)" "$TS" >"$OUT/status.json"
harden "$OUT/status.json"
if ((KEEP > 0)); then
  # Our own files only, oldest first.
  ls -1 "$OUT"/ledger-2*.json 2>/dev/null | sort | awk -v k="$KEEP" '{ a[NR] = $0 } END { for (i = 1; i <= NR - k; i++) print a[i] }' | while read -r old; do
    ts=$(basename "$old" .json); ts=${ts#ledger-}
    rm -f "$old" "$OUT/journal-$ts.jsonl"
  done
fi
log "ledger snapshot ledger-$TS.json written"
