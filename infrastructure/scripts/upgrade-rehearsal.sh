#!/usr/bin/env bash
# Rehearses the documented Phase 5 -> current upgrade (docs/phase6/MIGRATION-RECOVERY.md) on an isolated stack:
# builds the Phase 5 commit in a temporary git worktree, creates accounts with it, takes the documented pg_dump,
# brings the SAME project up on the current checkout (same volumes), and checks the result; then rolls the code
# back to Phase 5 as documented and checks that again. Never touches the main project or production.
set -euo pipefail
cd "$(dirname "$0")/../.."
# shellcheck source=lib/isolation.sh
source infrastructure/scripts/lib/isolation.sh
load_isolation_file .env.isolation
heavy_lock_acquire "upgrade-rehearsal"
assert_disk_space

PHASE5=${PHASE5_COMMIT:-dd47a9c}
PROJECT=magdurlar-upg-$(openssl rand -hex 4)
assert_fresh_project "$PROJECT"
DEFAULTS=$(default_subnets e2e)
EDGE=$(sed -n 's/^EDGE_SUBNET=//p' <<<"$DEFAULTS")
INTERNAL=$(sed -n 's/^INTERNAL_SUBNET=//p' <<<"$DEFAULTS")
assert_subnet_free "$EDGE"; assert_subnet_free "$INTERNAL"
PORT=${REHEARSAL_HTTP_PORT:-18083}
assert_port_free "$PORT"
HERE=$PWD
OLD=$(mktemp -d)/phase5
ENV_FILE=$(mktemp)
DUMP=$(mktemp -d)
git worktree add --detach "$OLD" "$PHASE5" >/dev/null 2>&1
cat >"$ENV_FILE" <<ENVEOF
NODE_ENV=test
PUBLIC_ORIGIN=http://localhost:${PORT}
HTTP_PORT=${PORT}
POSTGRES_USER=upg
POSTGRES_PASSWORD=$(openssl rand -hex 16)
POSTGRES_DB=upg
REDIS_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
REGISTRATION_MODE=open
REGISTER_RATE_LIMIT_MAX=1000
GLOBAL_RATE_LIMIT_MAX=3000
EDGE_SUBNET=${EDGE}
EDGE_GATEWAY=${EDGE%.0/24}.1
NGINX_REAL_IP_FROM=${EDGE%.0/24}.1/32
INTERNAL_SUBNET=${INTERNAL}
ENVEOF
new() { env "${COMPOSE_ISOLATION_UNSET[@]}" docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f "$HERE/compose.yaml" -f "$HERE/compose.isolated.yaml" "$@"; }
old() { env "${COMPOSE_ISOLATION_UNSET[@]}" docker compose -p "$PROJECT" --project-directory "$OLD" --env-file "$ENV_FILE" -f "$OLD/compose.yaml" -f "$OLD/compose.isolated.yaml" "$@"; }
cleanup() {
  new down -v --rmi local --remove-orphans >/dev/null 2>&1 || true
  git worktree remove --force "$OLD" >/dev/null 2>&1 || true
  rm -rf "$ENV_FILE" "$DUMP"
  heavy_lock_release
}
trap cleanup EXIT

FAILS=0
ok() { printf 'ok    %s\n' "$*"; }
bad() { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }
expect() { [[ "$2" == "$3" ]] && ok "$1" || bad "$1 (got '$2', wanted '$3')"; }
BASE="http://127.0.0.1:${PORT}"
ORIGIN="http://localhost:${PORT}"
post() { curl -s -o "$DUMP/body" -w '%{http_code}' -D "$DUMP/headers" -H "origin: $ORIGIN" -H 'content-type: application/json' ${3:+-H "cookie: $3"} -d "$2" "$BASE$1"; }
get() { curl -s -o "$DUMP/body" -w '%{http_code}' -H "origin: $ORIGIN" ${2:+-H "cookie: $2"} "$BASE$1"; }
cookie() { grep -i '^set-cookie:' "$DUMP/headers" | sed 's/^[Ss]et-[Cc]ookie: *//; s/;.*//' | paste -sd';' - | sed 's/;/; /g'; }
settle() { for _ in $(seq 1 30); do [[ "$(get /api/config)" == 200 ]] && return; sleep 2; done; }

echo "== Phase 5 ($PHASE5) stack"
old up -d --build --wait --wait-timeout 300 >/dev/null
CODES=""
declare -a COOKIES=()
for n in 1 2 3; do
  c=$(post /api/register "{\"username\":\"upg_user$n\",\"displayName\":\"Upg $n\",\"password\":\"correct-horse-battery\"}")
  CODES+="$c "
  COOKIES+=("$(cookie)")
done
expect "three accounts registered by Phase 5" "$CODES" "201 201 201 "
expect "a Phase 5 session is valid" "$(get /api/me "${COOKIES[0]}")" 200

echo "== documented step 1: back up"
(umask 077 && tmp=$(mktemp "$DUMP/backup-phase5.XXXXXX") && old exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' >"$tmp" && test -s "$tmp" && mv "$tmp" "$DUMP/backup-phase5.dump")
expect "dump readable" "$(old exec -T postgres sh -c 'pg_restore --list >/dev/null && echo yes' <"$DUMP/backup-phase5.dump")" yes

echo "== documented steps 2-3: configure and bring up the current release on the same volumes"
{ echo "DELETION_LEDGER_KEY=$(openssl rand -hex 32)"; echo "RETENTION_MODE=dry-run"; } >>"$ENV_FILE"
new up -d --build --wait --wait-timeout 300 >/dev/null
settle
MIG=$(docker inspect -f '{{.State.ExitCode}}' "$(new ps -a -q migrate | head -1)")
expect "the migrate job applied cleanly (exit 0)" "$MIG" 0
expect "a Phase 5 session still works after the upgrade" "$(get /api/me "${COOKIES[0]}")" 200
USER_ROWS=$(new exec -T postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -Atc "SELECT count(*) FROM \"user\" WHERE \"lastActiveAt\" IS NOT NULL"')
expect "all three accounts have a lastActiveAt after the backfill" "$USER_ROWS" 3
expect "an existing user can sign in" "$(post /api/login '{"username":"upg_user2","password":"correct-horse-battery"}')" 200
LS=$(new run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts status)
grep -q '"restorePending":null' <<<"$LS" && ok "ledger status clean after upgrade" || bad "ledger status: $LS"
expect "ready endpoint answers" "$(get /api/health/ready)" 200

echo "== documented rollback: Phase 5 code on the migrated schema"
new stop api nginx >/dev/null
old up -d --build --wait --wait-timeout 300 >/dev/null
settle
expect "Phase 5 code accepts a session after the rollback" "$(get /api/me "${COOKIES[1]}")" 200
expect "Phase 5 code signs in" "$(post /api/login '{"username":"upg_user3","password":"correct-horse-battery"}')" 200

echo
if ((FAILS > 0)); then echo "UPGRADE REHEARSAL FAILED ($FAILS check(s))"; exit 1; fi
echo "UPGRADE REHEARSAL PASSED (isolated stack, small data; not a production rehearsal)"
