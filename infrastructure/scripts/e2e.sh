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

# A fresh project name per run. It must not match any existing project, volume, network or container,
# because cleanup runs `down -v` on it; the host port and edge subnet must be free. Abort otherwise.
PROJECT=${E2E_PROJECT:-${E2E_PROJECT_PREFIX:-magdurlar-e2e}-$(openssl rand -hex 4)}
assert_fresh_project "$PROJECT"
EDGE=${E2E_EDGE_SUBNET:-172.31.88.0/24}
assert_subnet_free "$EDGE"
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
ENABLE_TEST_GAMES=true
ROOM_RECONNECT_GRACE_SEC=60
EDGE_SUBNET=${EDGE}
EDGE_GATEWAY=${EDGE_GW}
NGINX_REAL_IP_FROM=${EDGE_GW}/32
EOF

COMPOSE=(env "${COMPOSE_ISOLATION_UNSET[@]}" docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f compose.yaml)
cleanup() {
  if [[ "${E2E_KEEP:-0}" != "1" ]]; then "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; fi
  rm -f "$ENV_FILE"
}
trap cleanup EXIT

"${COMPOSE[@]}" up -d --build --wait --wait-timeout 240 >/dev/null || {
  "${COMPOSE[@]}" logs --tail 60 api nginx >&2 || true
  exit 1
}
E2E_BASE_URL="http://localhost:${PORT}" bunx playwright test "$@" || {
  status=$?
  "${COMPOSE[@]}" logs --tail 60 api >&2 || true
  exit $status
}