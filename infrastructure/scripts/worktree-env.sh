#!/usr/bin/env bash
# Creates .env and .env.isolation for one Phase 2 worktree, with fresh development-only credentials
# generated here (never copied from another checkout) and the track's dedicated compose project, ports,
# subnets and test databases (docs/phase2/PLAN.md §7). Run from the worktree root in any shell:
#   bun run worktree:env <int|pisti|satranc|tavla|dama|okey|batak>
#   bun run worktree:env <track> --refresh-network
# Refuses to overwrite existing files and refuses to run in the main checkout. --refresh-network rewrites
# only the network keys of an existing .env (credentials stay) and regenerates .env.isolation; afterwards
# run `docker compose -p mg-<track> -f compose.yaml -f compose.dev.yaml down` (no -v) so the networks are
# recreated with the new subnets on the next `bun run services`.
set -euo pipefail
cd "$(dirname "$0")/../.."

track=${1:-}
mode=${2:-create}
case "$mode" in create | --refresh-network) ;; *)
  echo "usage: worktree-env.sh <track> [--refresh-network]" >&2
  exit 2
  ;;
esac
case "$track" in
  int) n=0 ;; pisti) n=1 ;; satranc) n=2 ;; tavla) n=3 ;; dama) n=4 ;; okey) n=5 ;; batak) n=6 ;;
  *)
    echo "usage: worktree-env.sh <int|pisti|satranc|tavla|dama|okey|batak>" >&2
    exit 2
    ;;
esac

git_dir=$(cd "$(git rev-parse --git-dir)" && pwd -P)
common_dir=$(cd "$(git rev-parse --git-common-dir)" && pwd -P)
if [[ "$git_dir" == "$common_dir" ]]; then
  echo "refusing: run this in a linked Phase 2 worktree, not the main checkout" >&2
  exit 1
fi
for f in .env .env.isolation; do
  if [[ "$mode" == create && -e "$f" ]]; then
    echo "refusing: $f already exists (delete it yourself if you really want new credentials)" >&2
    exit 1
  fi
done

project="mg-$track"
pg_port=$((55440 + n))
redis_port=$((56380 + n))
http_port=$((8090 + n))
# Fixed /24s inside 10.93.0.0/16 (infrastructure/scripts/lib/subnets.ts): never Docker's default pools.
plan() { bun infrastructure/scripts/lib/subnets.ts "$track" "$1" | sed -n "s/^$2=//p"; }
dev_subnet=$(plan dev EDGE_SUBNET)
dev_internal=$(plan dev INTERNAL_SUBNET)
dev_hostdev=$(plan dev HOSTDEV_SUBNET)
dev_gateway="${dev_subnet%.0/24}.1"
e2e_port=$((18190 + n))
e2e_subnet=$(plan e2e EDGE_SUBNET)
e2e_internal=$(plan e2e INTERNAL_SUBNET)
smoke_port=$((18290 + n))
smoke_subnet=$(plan smoke EDGE_SUBNET)
smoke_internal=$(plan smoke INTERNAL_SUBNET)
[[ -n "$dev_subnet" && -n "$dev_internal" && -n "$dev_hostdev" && -n "$e2e_internal" && -n "$smoke_internal" ]] ||
  { echo "cannot compute subnets (is bun installed?)" >&2; exit 1; }
db_user="magdurlar"
db_name="magdurlar"
test_db="magdurlar_${track}_test"
pg_password=$(openssl rand -hex 24)
redis_password=$(openssl rand -hex 24)
auth_secret=$(openssl rand -hex 32)

# Start from the committed template so every key stays documented, then override what we own.
# (A case statement instead of an associative array: macOS ships bash 3.2.)
value_for() {
  case "$1" in
    NODE_ENV) echo development ;;
    PUBLIC_ORIGIN) echo "http://localhost:$http_port" ;;
    HTTP_PORT) echo "$http_port" ;;
    NGINX_REAL_IP_FROM) echo "$dev_gateway/32" ;;
    EDGE_SUBNET) echo "$dev_subnet" ;;
    EDGE_GATEWAY) echo "$dev_gateway" ;;
    POSTGRES_USER) echo "$db_user" ;;
    POSTGRES_PASSWORD) echo "$pg_password" ;;
    POSTGRES_DB) echo "$db_name" ;;
    REDIS_PASSWORD) echo "$redis_password" ;;
    BETTER_AUTH_SECRET) echo "$auth_secret" ;;
    REGISTRATION_MODE) echo open ;;
    REGISTRATION_INVITE_CODE) echo "" ;;
    ENABLE_TEST_GAMES) echo true ;;
    DATABASE_URL) echo "postgresql://$db_user:$pg_password@127.0.0.1:$pg_port/$db_name" ;;
    REDIS_URL) echo "redis://:$redis_password@127.0.0.1:$redis_port" ;;
    TEST_DATABASE_URL) echo "postgresql://$db_user:$pg_password@127.0.0.1:$pg_port/$test_db" ;;
    TEST_REDIS_URL) echo "redis://:$redis_password@127.0.0.1:$redis_port/15" ;;
    *) return 1 ;;
  esac
}
umask 077
write_isolation() {
  cat >.env.isolation <<EOF
# Test isolation for track '$track' (read by infrastructure/scripts/e2e.sh and smoke.sh).
E2E_PROJECT_PREFIX=$project-e2e
E2E_HTTP_PORT=$e2e_port
E2E_EDGE_SUBNET=$e2e_subnet
E2E_INTERNAL_SUBNET=$e2e_internal
SMOKE_PROJECT_PREFIX=$project-smoke
SMOKE_HTTP_PORT=$smoke_port
SMOKE_EDGE_SUBNET=$smoke_subnet
SMOKE_INTERNAL_SUBNET=$smoke_internal
EOF
}

if [[ "$mode" == --refresh-network ]]; then
  [[ -f .env ]] || { echo "refusing: no .env to refresh (run without --refresh-network first)" >&2; exit 1; }
  grep -qx "COMPOSE_PROJECT_NAME=$project" .env ||
    { echo "refusing: .env does not belong to track '$track' (COMPOSE_PROJECT_NAME=$project expected)" >&2; exit 1; }
  tmp=$(mktemp .env.refresh.XXXXXX)
  # Only network keys change; every other line, including the credentials, is copied unchanged.
  while IFS= read -r line || [[ -n "$line" ]]; do
    case "${line%%=*}" in
      EDGE_SUBNET) echo "EDGE_SUBNET=$dev_subnet" ;;
      EDGE_GATEWAY) echo "EDGE_GATEWAY=$dev_gateway" ;;
      NGINX_REAL_IP_FROM) echo "NGINX_REAL_IP_FROM=$dev_gateway/32" ;;
      INTERNAL_SUBNET | HOSTDEV_SUBNET) ;;
      *) echo "$line" ;;
    esac
  done <.env >"$tmp"
  grep -q '^EDGE_SUBNET=' "$tmp" || echo "EDGE_SUBNET=$dev_subnet" >>"$tmp"
  grep -q '^EDGE_GATEWAY=' "$tmp" || echo "EDGE_GATEWAY=$dev_gateway" >>"$tmp"
  grep -q '^NGINX_REAL_IP_FROM=' "$tmp" || echo "NGINX_REAL_IP_FROM=$dev_gateway/32" >>"$tmp"
  printf 'INTERNAL_SUBNET=%s\nHOSTDEV_SUBNET=%s\n' "$dev_internal" "$dev_hostdev" >>"$tmp"
  mv "$tmp" .env
  write_isolation
  echo "refreshed network settings for track '$track' (credentials unchanged):"
  echo "  dev edge $dev_subnet · internal $dev_internal · hostdev $dev_hostdev · e2e $e2e_subnet/$e2e_internal · smoke $smoke_subnet/$smoke_internal"
  echo "next: docker compose -p $project -f compose.yaml -f compose.dev.yaml down   (no -v; keeps your data)"
  exit 0
fi

{
  echo "# Generated by infrastructure/scripts/worktree-env.sh for track '$track'. Development only; never commit."
  echo "COMPOSE_PROJECT_NAME=$project"
  echo "POSTGRES_PORT=$pg_port"
  echo "REDIS_PORT=$redis_port"
  echo "INTERNAL_SUBNET=$dev_internal"
  echo "HOSTDEV_SUBNET=$dev_hostdev"
  while IFS= read -r line || [[ -n "$line" ]]; do
    key=${line%%=*}
    if [[ "$line" =~ ^[A-Z_]+= ]] && value=$(value_for "$key"); then
      echo "$key=$value"
    else
      echo "$line"
    fi
  done <.env.example
} >.env
if grep -qiE '^[A-Z_]+=.*change-me' .env; then
  rm -f .env
  echo "generated .env still contains a placeholder; .env.example has a key this script does not set" >&2
  exit 1
fi
cat >.env.isolation <<EOF
# Test isolation for track '$track' (read by infrastructure/scripts/e2e.sh and smoke.sh).
E2E_PROJECT_PREFIX=$project-e2e
E2E_HTTP_PORT=$e2e_port
E2E_EDGE_SUBNET=$e2e_subnet
SMOKE_PROJECT_PREFIX=$project-smoke
SMOKE_HTTP_PORT=$smoke_port
SMOKE_EDGE_SUBNET=$smoke_subnet
EOF

# shellcheck source=lib/isolation.sh
source infrastructure/scripts/lib/isolation.sh
warn() { echo "warning: $*" >&2; }
for port in "$pg_port" "$redis_port" "$http_port"; do
  (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null && warn "port $port is already in use (another stack?)"
done
for subnet in "$dev_subnet" "$dev_internal" "$dev_hostdev" "$e2e_subnet" "$e2e_internal" "$smoke_subnet" "$smoke_internal"; do
  (assert_subnet_free "$subnet" "$project") 2>/dev/null || warn "subnet $subnet overlaps an existing Docker network or host route"
done

echo "wrote .env and .env.isolation for track '$track':"
echo "  compose project $project · postgres 127.0.0.1:$pg_port · redis 127.0.0.1:$redis_port · http://localhost:$http_port"
echo "  test db $test_db (redis db 15) · dev $dev_subnet/$dev_internal/$dev_hostdev · e2e :$e2e_port $e2e_subnet · smoke :$smoke_port $smoke_subnet"