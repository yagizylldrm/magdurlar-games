#!/usr/bin/env bash
# Restore rehearsal in a throwaway PostgreSQL and Redis. Nothing production is touched: it creates its own
# network, containers and volume (all named mgre-<random>) and removes exactly those at the end. It restores
# the dump, applies migrations, reconciles the ledger like restore.sh does, and then checks the result.
#
#   infrastructure/backup/rehearse-restore.sh <backup-dir> [--ledger <newer ledger.json>] [--journal <newer journal.jsonl>]
#
# The deletion-ledger key is read from the running api container's environment and handed to the rehearsal
# container through the environment (never printed, never on a command line).
#
# Exit: 0 every check passed; 3 a check failed; 2 usage.
set -Eeuo pipefail
umask 077
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

DIR=${1:-}
[[ -n "$DIR" && -d "$DIR" ]] || die "usage: rehearse-restore.sh <backup-dir> [--ledger FILE] [--journal FILE]" 2
shift
NEWER_LEDGER="" NEWER_JOURNAL=""
while (($#)); do
  case "$1" in
    --ledger) NEWER_LEDGER=$2; shift 2 ;;
    --journal) NEWER_JOURNAL=$2; shift 2 ;;
    *) die "unknown option $1" 2 ;;
  esac
done

ID="mgre-$(openssl rand -hex 4)"
NET="$ID-net" PG="$ID-pg" RD="$ID-redis" VOL="$ID-ledger"
PGPASS=$(openssl rand -hex 16)
PG_IMAGE=$(compose config 2>/dev/null | awk '/image: postgres/ {print $2; exit}')
PG_IMAGE=${PG_IMAGE:-postgres:18-alpine}
REDIS_IMAGE=$(compose config 2>/dev/null | awk '/image: redis/ {print $2; exit}')
REDIS_IMAGE=${REDIS_IMAGE:-redis:8-alpine}
API_IMAGE=${REHEARSAL_API_IMAGE:-$(compose config --images 2>/dev/null | grep -E -- '-api$' | head -1)}
[[ -n "$API_IMAGE" ]] || die "cannot find the api image (set REHEARSAL_API_IMAGE)"
KEY=$(compose exec -T api printenv DELETION_LEDGER_KEY 2>/dev/null | tr -d '\r\n' || true)
[[ -n "$KEY" ]] || die "cannot read DELETION_LEDGER_KEY from the running api container"
export DELETION_LEDGER_KEY=$KEY

WORK=$(mktemp -d)
cleanup() {
  docker rm -f "$PG" "$RD" >/dev/null 2>&1 || true
  docker volume rm "$VOL" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

FAILS=0
ok() { printf 'ok    %s\n' "$*"; }
bad() { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }
psql_q() { docker exec -e PGPASSWORD="$PGPASS" "$PG" psql -U rehearsal -d rehearsal -Atc "$1"; }

docker network create --internal "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" -e POSTGRES_USER=rehearsal -e POSTGRES_PASSWORD="$PGPASS" -e POSTGRES_DB=rehearsal "$PG_IMAGE" >/dev/null
docker run -d --name "$RD" --network "$NET" "$REDIS_IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec "$PG" pg_isready -U rehearsal -d rehearsal >/dev/null 2>&1 && break; sleep 1; done
docker exec "$PG" pg_isready -U rehearsal -d rehearsal >/dev/null || die "the rehearsal database did not start"
docker volume create "$VOL" >/dev/null

cli() { # stdin passes through; $@ are ledger-cli arguments
  docker run --rm -i --network "$NET" --user bun -v "$VOL:/var/lib/magdurlar/ledger" \
    -e NODE_ENV=production -e PUBLIC_ORIGIN=https://rehearsal.invalid \
    -e DATABASE_URL="postgresql://rehearsal:$PGPASS@$PG:5432/rehearsal" -e REDIS_URL="redis://$RD:6379" \
    -e BETTER_AUTH_SECRET="$(printf '%064d' 7)" -e DELETION_LEDGER_KEY \
    -e LEDGER_JOURNAL_DIR=/var/lib/magdurlar/ledger -e LOG_LEVEL=silent \
    "$API_IMAGE" bun apps/api/src/privacy/ledger-cli.ts "$@"
}
run_code() { set +e; out=$("$@"); code=$?; set -e; }

log "restoring $(basename "$DIR") into the throwaway database"
docker exec -i -e PGPASSWORD="$PGPASS" "$PG" pg_restore -U rehearsal -d rehearsal --no-owner --exit-on-error <"$DIR/database.dump"
docker run --rm --network "$NET" -e DATABASE_URL="postgresql://rehearsal:$PGPASS@$PG:5432/rehearsal" -e NODE_ENV=production \
  "$API_IMAGE" bun run --cwd packages/database migrate:deploy >/dev/null
ok "dump restored and migrations applied"

USERS_BEFORE=$(psql_q 'SELECT count(*) FROM "user"')
HOLDS_BEFORE=$(psql_q 'SELECT count(*) FROM legal_hold')
psql_q "UPDATE session SET \"expiresAt\" = now() AT TIME ZONE 'utc'" >/dev/null
LIVE_SESSIONS=$(psql_q "SELECT count(*) FROM session WHERE \"expiresAt\" > now() AT TIME ZONE 'utc'")
[[ "$LIVE_SESSIONS" == 0 ]] && ok "no restored session is usable" || bad "$LIVE_SESSIONS restored sessions are still valid"

cli mark-restore-pending "rehearsal" >/dev/null
[[ -z "$NEWER_JOURNAL" ]] || cli import-journal - <"$NEWER_JOURNAL" >/dev/null
STATUS_BEFORE=$(cli status)
grep -q '"restorePending":{' <<<"$STATUS_BEFORE" && ok "restore marker is set while unreconciled" || bad "restore marker missing"

# Missing or incompatible key, and tampered or incomplete files, must fail safely.
WRONG_KEY=$(printf "x%.0s" $(seq 1 40))
DELETION_LEDGER_KEY=$WRONG_KEY run_code cli reconcile - --accept-stale <"$DIR/ledger.json"
[[ $code == 4 ]] && ok "an incompatible key is refused (exit 4)" || bad "wrong key gave exit $code"
sed 's/"mac":"[0-9a-f]\{4\}/"mac":"0000/' "$DIR/ledger.json" >"$WORK/tampered.json"
run_code cli reconcile - --accept-stale <"$WORK/tampered.json"
[[ $code == 4 ]] && ok "a tampered ledger is refused (exit 4)" || bad "tampered ledger gave exit $code"
head -c 200 "$DIR/ledger.json" >"$WORK/cut.json"
run_code cli reconcile - --accept-stale <"$WORK/cut.json"
[[ $code == 4 ]] && ok "an incomplete ledger is refused (exit 4)" || bad "incomplete ledger gave exit $code"
run_code cli reconcile - --max-age-hours typo <"$DIR/ledger.json"
[[ $code == 4 ]] && ok "a malformed --max-age-hours is refused, not ignored (exit 4)" || bad "malformed option gave exit $code"
USERS_AFTER_REFUSALS=$(psql_q 'SELECT count(*) FROM "user"')
[[ "$USERS_AFTER_REFUSALS" == "$USERS_BEFORE" ]] && ok "refused attempts changed nothing" || bad "a refused attempt changed the database"

# Reconcile: oldest source first, then the newer one if given.
args=(reconcile - --accept-stale --acknowledge-held)
[[ -z "$NEWER_LEDGER" ]] || args=(reconcile - --accept-stale --keep-marker --acknowledge-held)
run_code cli "${args[@]}" <"$DIR/ledger.json"
[[ $code == 0 ]] && ok "reconcile of the backup's own ledger: $out" || bad "reconcile exit $code"
if [[ -n "$NEWER_LEDGER" ]]; then
  run_code cli reconcile - --accept-stale --acknowledge-held <"$NEWER_LEDGER"
  [[ $code == 0 ]] && ok "reconcile of the newer ledger: $out" || bad "newer ledger reconcile exit $code"
fi

STATUS_AFTER=$(cli status)
grep -q '"resurrected":0' <<<"$STATUS_AFTER" && ok "no deleted account remains" || bad "deleted accounts remain: $STATUS_AFTER"
grep -q '"restorePending":null' <<<"$STATUS_AFTER" && ok "restore marker lifted after reconciliation" || bad "marker still set"
HOLDS_AFTER=$(psql_q 'SELECT count(*) FROM legal_hold')
((HOLDS_AFTER >= HOLDS_BEFORE)) && ok "legal holds kept ($HOLDS_BEFORE before, $HOLDS_AFTER after)" || bad "legal holds were lost"
USERS_AFTER=$(psql_q 'SELECT count(*) FROM "user"')
ok "accounts: $USERS_BEFORE restored, $USERS_AFTER after reconciliation"
run_code cli reconcile - --accept-stale --acknowledge-held <"${NEWER_LEDGER:-$DIR/ledger.json}"
grep -q '"deleted":0' <<<"$out" && ok "a second replay changes nothing (idempotent)" || bad "second replay: $out"
ORPHANS=$(psql_q 'SELECT count(*) FROM room_member m LEFT JOIN "user" u ON u.id = m."userId" WHERE u.id IS NULL')
[[ "$ORPHANS" == 0 ]] && ok "no seat refers to a missing account" || bad "$ORPHANS orphaned seats"

echo "Restore rehearsal of $(basename "$DIR") ($USERS_BEFORE accounts in the dump): $([[ $FAILS == 0 ]] && echo PASSED || echo "FAILED ($FAILS)")"
echo "This proves the dump restores and reconciles in a throwaway database; it does not test the production volumes, the host or off-host copies."
((FAILS == 0)) || exit 3
