#!/usr/bin/env bash
# End-to-end tests: starts an isolated compose stack built from the production images
# (NODE_ENV=test so the test-only fixture game is registered), runs Playwright, tears down.
# Set E2E_BASE_URL to run against an already running stack instead (e.g. the dev stack).
set -euo pipefail
cd "$(dirname "$0")/../.."

if [[ -n "${E2E_BASE_URL:-}" ]]; then
  exec bunx playwright test "$@"
fi

# shellcheck source=lib/isolation.sh
source infrastructure/scripts/lib/isolation.sh
# Per-worktree settings (written by worktree-env.sh); explicit environment variables win.
load_isolation_file .env.isolation

# Heavy Docker work is serialized across worktrees, and needs disk headroom (docs/phase2/PLAN.md §7).
trap heavy_lock_release EXIT
heavy_lock_acquire "e2e"
assert_disk_space

# A fresh project name per run. It must not match any existing project, volume, network or container,
# because cleanup runs `down -v` on it; the host port and every subnet must be free. Abort otherwise.
PROJECT=${E2E_PROJECT:-${E2E_PROJECT_PREFIX:-magdurlar-e2e}-$(openssl rand -hex 4)}
assert_fresh_project "$PROJECT"
DEFAULTS=$(default_subnets e2e)
EDGE=${E2E_EDGE_SUBNET:-$(sed -n 's/^EDGE_SUBNET=//p' <<<"$DEFAULTS")}
INTERNAL=${E2E_INTERNAL_SUBNET:-$(sed -n 's/^INTERNAL_SUBNET=//p' <<<"$DEFAULTS")}
[[ "$EDGE" != "$INTERNAL" ]] || isolation_fail "edge and internal subnets must differ"
assert_subnet_free "$EDGE"
assert_subnet_free "$INTERNAL"
EDGE_GW="${EDGE%.0/24}.1"
PORT=${E2E_HTTP_PORT:-18081}
assert_port_free "$PORT"
ENV_FILE=$(mktemp)
cat >"$ENV_FILE" <<EOF
NODE_ENV=test
PUBLIC_ORIGIN=http://localhost:${PORT}
HTTP_PORT=${PORT}
POSTGRES_USER=e2e
POSTGRES_PASSWORD=$(openssl rand -hex 16)
POSTGRES_DB=e2e
REDIS_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
REGISTRATION_MODE=open
DELETION_LEDGER_KEY=$(openssl rand -hex 32)
ENABLE_TEST_GAMES=true
# Short so disconnect.e2e.ts can watch a table expire; the 300 s default is covered by API tests.
ROOM_RECONNECT_GRACE_SEC=20
# Every browser reaches the API from the nginx gateway address; specs register many users per run.
REGISTER_RATE_LIMIT_MAX=1000
GLOBAL_RATE_LIMIT_MAX=3000
EDGE_SUBNET=${EDGE}
EDGE_GATEWAY=${EDGE_GW}
NGINX_REAL_IP_FROM=${EDGE_GW}/32
INTERNAL_SUBNET=${INTERNAL}
EOF

COMPOSE=(env "${COMPOSE_ISOLATION_UNSET[@]}" docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f compose.yaml -f compose.isolated.yaml)
cleanup() {
  if [[ "${E2E_KEEP:-0}" != "1" ]]; then "${COMPOSE[@]}" down -v --rmi local --remove-orphans >/dev/null 2>&1 || true; fi
  rm -f "$ENV_FILE"
  heavy_lock_release
}
trap cleanup EXIT

"${COMPOSE[@]}" up -d --build --wait --wait-timeout 240 >/dev/null || {
  "${COMPOSE[@]}" logs --tail 60 api nginx >&2 || true
  exit 1
}
E2E_PROJECT="$PROJECT" E2E_BASE_URL="http://localhost:${PORT}" bunx playwright test "$@" || {
  status=$?
  "${COMPOSE[@]}" logs --tail 60 api >&2 || true
  exit $status
}