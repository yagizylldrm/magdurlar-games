#!/usr/bin/env bash
# Infrastructure smoke test: builds and starts the production compose stack under
# an isolated project name, then checks health, proxying, WebSocket upgrades,
# network isolation, non-root users and graceful shutdown. Always tears down.
set -euo pipefail
cd "$(dirname "$0")/../.."

# shellcheck source=lib/isolation.sh
source infrastructure/scripts/lib/isolation.sh
# Per-worktree settings (written by worktree-env.sh); explicit environment variables win.
load_isolation_file .env.isolation

# Heavy Docker work is serialized across worktrees, and needs disk headroom (docs/phase2/PLAN.md §7).
trap heavy_lock_release EXIT
heavy_lock_acquire "smoke"
assert_disk_space

# A fresh project name per run. It must not match any existing project, volume, network or container,
# because cleanup runs `down -v` on it; the host port and every subnet must be free. Abort otherwise.
PROJECT=${SMOKE_PROJECT:-${SMOKE_PROJECT_PREFIX:-magdurlar-smoke}-$(openssl rand -hex 4)}
assert_fresh_project "$PROJECT"
DEFAULTS=$(default_subnets smoke)
EDGE=${SMOKE_EDGE_SUBNET:-$(sed -n 's/^EDGE_SUBNET=//p' <<<"$DEFAULTS")}
INTERNAL=${SMOKE_INTERNAL_SUBNET:-$(sed -n 's/^INTERNAL_SUBNET=//p' <<<"$DEFAULTS")}
[[ "$EDGE" != "$INTERNAL" ]] || isolation_fail "edge and internal subnets must differ"
assert_subnet_free "$EDGE"
assert_subnet_free "$INTERNAL"
EDGE_GW="${EDGE%.0/24}.1"
PORT=${SMOKE_HTTP_PORT:-18080}
assert_port_free "$PORT"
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
DELETION_LEDGER_KEY=$(openssl rand -hex 32)
COMPLIANCE_LAUNCH_APPROVED=true
ENABLE_TEST_GAMES=${SMOKE_ENABLE_TEST_GAMES:-false}
EDGE_SUBNET=${EDGE}
EDGE_GATEWAY=${EDGE_GW}
NGINX_REAL_IP_FROM=${EDGE_GW}/32
INTERNAL_SUBNET=${INTERNAL}
EOF

# No free-form compose arguments: they could override the project name checked above.
COMPOSE=(env "${COMPOSE_ISOLATION_UNSET[@]}" docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f compose.yaml -f compose.isolated.yaml)
cleanup() {
  if [[ "$KEEP" != "1" ]]; then "${COMPOSE[@]}" down -v --rmi local --remove-orphans >/dev/null 2>&1 || true; fi
  rm -f "$ENV_FILE"
  heavy_lock_release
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

# Production configuration: exactly the eight real games, all available, no fixture.
GAMES_JSON=$(curl -fsS "$BASE/api/games") || fail "GET /api/games"
GAMES_JSON="$GAMES_JSON" bun -e '
  const games = JSON.parse(process.env.GAMES_JSON ?? "{}").games ?? [];
  const ids = games.map((g) => g.id).sort().join(",");
  const want = "dama,esli-batak,ihaleli-batak,okey,okey-101,pisti,satranc,tavla";
  const ok = ids === want && games.every((g) => g.available === true && !g.testOnly);
  if (!ok) { console.error("games: " + JSON.stringify(games.map((g) => [g.id, g.available, g.testOnly]))); process.exit(1); }
' || fail "/api/games must list exactly the eight available production games and no fixture"
pass "/api/games lists exactly eight available games, no fixture"

curl -fsSI "$BASE/" | grep -qi "content-security-policy" || fail "security headers on SPA"
curl -fsS "$BASE/lobi" | grep -q '<div id="root">' || fail "SPA fallback"
pass "SPA served with security headers and history fallback"

# Logs: a room code, a query string and a same-origin referrer naming a room must not appear in any service log.
curl -s -o /dev/null -H "Referer: ${BASE}/oda/SMKREFER1" "$BASE/oda/SMKCODE1?invite=SMKQUERY9" || true
curl -s -o /dev/null -H "Referer: ${BASE}/oda/SMKREFER1" "$BASE/api/health/live?token=SMKTOKEN7" || true
curl -s -o /dev/null "$BASE/ODA/SMKCODE2" "$BASE/Oda/SMKCODE3" || true # the web router matches the path case-insensitively
sleep 1
LOGS=$("${COMPOSE[@]}" logs --no-color nginx api 2>&1)
for needle in SMKCODE1 SMKCODE2 SMKCODE3 SMKQUERY9 SMKTOKEN7 SMKREFER1; do
  if grep -q "$needle" <<<"$LOGS"; then fail "log line contains $needle"; fi
done
grep -q '"GET /oda/-"' <<<"$LOGS" || fail "nginx access log lacks the redacted room path"
pass "nginx and api logs carry no room code, query string or room referrer"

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