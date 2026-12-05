#!/usr/bin/env bash
# Infrastructure smoke test: builds and starts the production compose stack under
# an isolated project name, then checks health, proxying, WebSocket upgrades,
# network isolation, non-root users and graceful shutdown. Always tears down.
set -euo pipefail
cd "$(dirname "$0")/../.."

# A fresh project name per run. An explicit name must not match any existing project or
# project-labelled volume, because cleanup runs `down -v` on it. Abort if Docker can't be queried.
PROJECT=${SMOKE_PROJECT:-magdurlar-smoke-$(openssl rand -hex 4)}
existing_projects=$(docker compose ls -a -q) || { echo "cannot list compose projects" >&2; exit 1; }
# Labelled volumes, plus unlabelled ones Compose would adopt by name (<project>_<volume>).
existing_volumes=$(
  docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT" &&
    docker volume ls -q --filter "name=^${PROJECT}_"
) || {
  echo "cannot list docker volumes" >&2
  exit 1
}
if grep -qx -- "$PROJECT" <<<"$existing_projects" || [[ -n "$existing_volumes" ]]; then
  echo "refusing to use existing compose project '$PROJECT' (cleanup would delete its volumes)" >&2
  exit 1
fi
PORT=${SMOKE_HTTP_PORT:-18080}
ORIGIN="http://localhost:${PORT}"
ENV_FILE=$(mktemp)
KEEP=${SMOKE_KEEP:-0}

cat >"$ENV_FILE" <<EOF
NODE_ENV=production
PUBLIC_ORIGIN=${ORIGIN}
HTTP_PORT=${PORT}
POSTGRES_USER=smoke
POSTGRES_PASSWORD=$(openssl rand -hex 16)
POSTGRES_DB=smoke
REDIS_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
REGISTRATION_MODE=open
ENABLE_TEST_GAMES=${SMOKE_ENABLE_TEST_GAMES:-false}
EOF

# No free-form compose arguments: they could override the project name checked above.
COMPOSE=(docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f compose.yaml)
cleanup() {
  if [[ "$KEEP" != "1" ]]; then "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; fi
  rm -f "$ENV_FILE"
}
trap cleanup EXIT

fail() { echo "SMOKE FAIL: $*" >&2; "${COMPOSE[@]}" logs --tail 40 api nginx >&2 || true; exit 1; }
pass() { echo "ok - $*"; }

"${COMPOSE[@]}" up -d --build --wait --wait-timeout 240 >/dev/null || fail "stack did not become healthy"
pass "stack healthy"

BASE="http://127.0.0.1:${PORT}"
[[ "$(curl -fsS "$BASE/healthz")" == "ok" ]] || fail "nginx /healthz"
pass "nginx healthz"

curl -fsS "$BASE/api/health/ready" | grep -q '"database":true,"redis":true' || fail "api readiness through nginx"
pass "api ready through nginx (database + redis)"

curl -fsSI "$BASE/" | grep -qi "content-security-policy" || fail "security headers on SPA"
curl -fsS "$BASE/lobi" | grep -q '<div id="root">' || fail "SPA fallback"
pass "SPA served with security headers and history fallback"

ws_status() {
  curl -s -o /dev/null -w '%{http_code}' --http1.1 --max-time 3 \
    -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" \
    -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" -H "Origin: $1" \
    "$BASE/socket.io/?EIO=4&transport=websocket" || true
}
[[ "$(ws_status "$ORIGIN")" == "101" ]] || fail "websocket upgrade through nginx"
pass "websocket upgrade through nginx"
[[ "$(ws_status "https://evil.example")" != "101" ]] || fail "foreign-origin websocket accepted"
pass "foreign-origin websocket rejected"

poll_status() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$@" "$BASE/socket.io/?EIO=4&transport=polling" || true
}
[[ "$(poll_status -H "Sec-Fetch-Site: same-origin")" == "200" ]] || fail "originless same-origin polling handshake"
[[ "$(poll_status -H "Sec-Fetch-Site: cross-site")" != "200" ]] || fail "cross-site polling handshake accepted"
pass "polling handshake honours Fetch Metadata"

for svc in postgres redis; do
  cid=$("${COMPOSE[@]}" ps -q "$svc")
  [[ -z "$(docker port "$cid")" ]] || fail "$svc publishes ports"
done
pass "postgres and redis publish no ports"

if "${COMPOSE[@]}" exec -T nginx getent hosts postgres >/dev/null 2>&1; then fail "nginx can resolve postgres"; fi
pass "edge network isolated from data services"

for svc in api nginx redis; do
  uid=$("${COMPOSE[@]}" exec -T "$svc" id -u)
  [[ "$uid" != "0" ]] || fail "$svc runs as root"
done
pg_uid=$("${COMPOSE[@]}" exec -T postgres sh -c "awk '/^Uid:/{print \$2}' /proc/1/status")
[[ "$pg_uid" != "0" ]] || fail "postgres server runs as root"
pass "containers run as non-root"

api_cid=$("${COMPOSE[@]}" ps -q api)
"${COMPOSE[@]}" stop -t 15 api >/dev/null
code=$(docker inspect -f '{{.State.ExitCode}}' "$api_cid")
[[ "$code" == "0" ]] || fail "api exit code $code after SIGTERM"
docker logs "$api_cid" 2>&1 | grep -q "shutdown complete" || fail "api did not log graceful shutdown"
pass "api shuts down gracefully on SIGTERM"

echo "SMOKE PASSED"
