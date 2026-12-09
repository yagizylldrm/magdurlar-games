# shellcheck shell=bash
# Isolation preflight shared by smoke.sh, e2e.sh and compose-dev.sh (sourced, not executed). Every check
# aborts the calling script before anything is created, so cleanup (down -v) can only ever hit resources
# the run made. Heavy Docker work (image builds, e2e, smoke) is serialized across all worktrees by a lock.

ISOLATION_LIB_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

isolation_fail() {
  echo "isolation check failed: $*" >&2
  exit 1
}

# Project name must be new: no compose project, no labelled or name-prefixed volumes, no networks or
# containers of that name. Cleanup runs `down -v` on it, so anything pre-existing would be deleted.
assert_fresh_project() {
  local project=$1 projects volumes networks containers
  [[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || isolation_fail "invalid project name '$project'"
  [[ "$project" != "magdurlar" ]] || isolation_fail "refusing the main development project name 'magdurlar'"
  projects=$(docker compose ls -a -q) || isolation_fail "cannot list compose projects"
  volumes=$(
    docker volume ls -q --filter "label=com.docker.compose.project=$project" &&
      docker volume ls -q --filter "name=^${project}_"
  ) || isolation_fail "cannot list docker volumes"
  networks=$(
    docker network ls -q --filter "label=com.docker.compose.project=$project" &&
      docker network ls -q --filter "name=^${project}_"
  ) || isolation_fail "cannot list docker networks"
  containers=$(docker ps -aq --filter "label=com.docker.compose.project=$project") ||
    isolation_fail "cannot list docker containers"
  if grep -qx -- "$project" <<<"$projects"; then isolation_fail "compose project '$project' already exists"; fi
  [[ -z "$volumes" ]] || isolation_fail "volumes of project '$project' already exist (cleanup would delete them)"
  [[ -z "$networks" ]] || isolation_fail "networks of project '$project' already exist"
  [[ -z "$containers" ]] || isolation_fail "containers of project '$project' already exist"
}

# Nothing may already listen on the host port nginx will publish.
assert_port_free() {
  local port=$1
  [[ "$port" =~ ^[0-9]+$ ]] && ((port > 1024 && port < 65536)) || isolation_fail "invalid port '$port'"
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then isolation_fail "port $port is already in use"; fi
}

# Subnets (CIDRs) of existing Docker networks, optionally excluding one compose project's own networks.
docker_network_subnets() {
  local exclude_project=${1:-} ids
  ids=$(docker network ls -q) || isolation_fail "cannot list docker networks"
  # shellcheck disable=SC2086
  docker network inspect $ids --format '{{index .Labels "com.docker.compose.project"}} {{range .IPAM.Config}}{{.Subnet}} {{end}}' |
    awk -v skip="$exclude_project" 'skip == "" || $1 != skip { for (i = 1; i <= NF; i++) if ($i ~ /\//) print $i }'
}

# A planned /24 must not overlap any existing Docker network (other stacks, other worktrees) or any host
# route (LAN, VPN). Pass a project name to ignore that project's own existing networks.
assert_subnet_free() {
  local subnet=$1 exclude_project=${2:-} existing routes
  [[ "$subnet" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.0/24$ ]] || isolation_fail "subnet must be an x.y.z.0/24 CIDR, got '$subnet'"
  existing=$(docker_network_subnets "$exclude_project")
  bun "$ISOLATION_LIB_DIR/subnet-overlap.ts" "$subnet" <<<"$existing" || isolation_fail "subnet $subnet is used by a Docker network"
  routes=$(host_routes | bun -e 'import { routeCidrs } from "'"$ISOLATION_LIB_DIR"'/subnets.ts"; console.log(routeCidrs(await Bun.stdin.text()).join("\n"))') ||
    isolation_fail "cannot read host routes"
  bun "$ISOLATION_LIB_DIR/subnet-overlap.ts" "$subnet" <<<"$routes" || isolation_fail "subnet $subnet overlaps a host route"
}

# IPv4 routes: `ip route` on Linux (netstat there prints destination and mask in separate columns).
host_routes() {
  if [[ "$(uname -s)" == Linux ]] && command -v ip >/dev/null 2>&1; then
    ip -4 route show
  else
    netstat -rn -f inet 2>/dev/null
  fi
}

# Free space on the host filesystem holding Docker Desktop's disk image and on the Docker VM itself.
# Builds of the production images need several GiB each; a full disk turns the VM read-only.
assert_disk_space() {
  local min_host=${MIN_HOST_FREE_GB:-20} min_docker=${MIN_DOCKER_FREE_GB:-20} host_kb docker_kb
  host_kb=$(df -Pk "$HOME" | awk 'NR == 2 { print $4 }')
  [[ "$host_kb" =~ ^[0-9]+$ ]] || isolation_fail "cannot read host free space"
  ((host_kb / 1048576 >= min_host)) ||
    isolation_fail "only $((host_kb / 1048576)) GiB free on the host (need $min_host; see docs/phase2/PLAN.md §7 Disk)"
  docker_kb=$(docker run --rm --network none --entrypoint df postgres:18-alpine -Pk / 2>/dev/null | awk 'NR == 2 { print $4 }')
  [[ "$docker_kb" =~ ^[0-9]+$ ]] || isolation_fail "cannot read Docker VM free space (is the VM filesystem read-only?)"
  ((docker_kb / 1048576 >= min_docker)) ||
    isolation_fail "only $((docker_kb / 1048576)) GiB free in the Docker VM (need $min_docker)"
  echo "disk preflight: host $((host_kb / 1048576)) GiB free, Docker VM $((docker_kb / 1048576)) GiB free" >&2
}

# One heavy Docker job (image build, e2e, smoke) at a time across all worktrees of this user.
# mkdir is atomic; the owner file records pid and purpose. A lock whose pid is gone is stale and taken over.
HEAVY_LOCK_DIR=${MAGDURLAR_LOCK_DIR:-$HOME/.cache/magdurlar}/docker-heavy.lock
# Removes the lock only if it is still stale when re-checked under a guard directory. Without the guard, a slow
# waiter that read a dead owner earlier could delete the lock another waiter has just taken over.
# Age of the lock directory in seconds (a lock another waiter has just taken is young, whatever our own wait was).
lock_age_sec() {
  local m
  # GNU first: on Linux `stat -f` succeeds but prints filesystem info instead of a timestamp.
  m=$(stat -c %Y "$HEAVY_LOCK_DIR" 2>/dev/null) || m=$(stat -f %m "$HEAVY_LOCK_DIR" 2>/dev/null) || m=""
  [[ "$m" =~ ^[0-9]+$ ]] || m=$(date +%s)
  echo $(($(date +%s) - m))
}
heavy_lock_reap() {
  local allow_unstamped=$1 guard="$HEAVY_LOCK_DIR.reap" owner pid
  if ! mkdir "$guard" 2>/dev/null; then
    # A reaper that died mid-reap leaves its guard behind; reaping takes milliseconds, so a minute-old guard is dead.
    [[ -n "$(find "$guard" -maxdepth 0 -mmin +1 2>/dev/null)" ]] && rmdir "$guard" 2>/dev/null
    return 0
  fi
  owner=$(cat "$HEAVY_LOCK_DIR/owner" 2>/dev/null || true)
  pid=${owner%% *}
  if [[ "$pid" =~ ^[0-9]+$ ]] && ! kill -0 "$pid" 2>/dev/null; then
    echo "removing stale heavy-Docker lock ($owner)" >&2
    rm -rf "$HEAVY_LOCK_DIR"
  elif [[ -z "$owner" && "$allow_unstamped" == 1 && -d "$HEAVY_LOCK_DIR" && "$(lock_age_sec)" -ge 5 ]]; then
    echo "removing unstamped heavy-Docker lock" >&2
    rm -rf "$HEAVY_LOCK_DIR"
  fi
  rmdir "$guard" 2>/dev/null || true
}
heavy_lock_acquire() {
  local purpose=$1 timeout=${HEAVY_LOCK_TIMEOUT_SEC:-3600} waited=0 owner pid
  mkdir -p "$(dirname "$HEAVY_LOCK_DIR")"
  until mkdir "$HEAVY_LOCK_DIR" 2>/dev/null; do
    owner=$(cat "$HEAVY_LOCK_DIR/owner" 2>/dev/null || true)
    pid=${owner%% *}
    if [[ "$pid" =~ ^[0-9]+$ ]] && ! kill -0 "$pid" 2>/dev/null; then
      heavy_lock_reap 0
      [[ -d "$HEAVY_LOCK_DIR" ]] || continue
    fi
    if [[ -z "$owner" ]] && ((waited >= 5)); then
      # Created but never stamped for 5 s: the creator died between mkdir and writing the owner file.
      heavy_lock_reap 1
      [[ -d "$HEAVY_LOCK_DIR" ]] || continue
    fi
    ((waited >= timeout)) && isolation_fail "timed out after ${waited}s waiting for the heavy-Docker lock held by: ${owner:-unknown}"
    ((waited % 30 == 0)) && echo "waiting for heavy-Docker lock held by: ${owner:-unknown}" >&2
    sleep 1
    waited=$((waited + 1))
  done
  echo "$$ $purpose $(pwd) $(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$HEAVY_LOCK_DIR/owner"
  HEAVY_LOCK_HELD=1
}
heavy_lock_release() {
  if [[ "${HEAVY_LOCK_HELD:-0}" == "1" ]]; then
    local owner
    owner=$(cat "$HEAVY_LOCK_DIR/owner" 2>/dev/null || true)
    [[ "${owner%% *}" == "$$" ]] && rm -rf "$HEAVY_LOCK_DIR"
    HEAVY_LOCK_HELD=0
  fi
}

# Default subnets for a stack kind when no .env.isolation sets them (main checkout, CI).
default_subnets() {
  bun "$ISOLATION_LIB_DIR/subnets.ts" default "$1"
}

# Loads per-worktree test isolation settings written by worktree-env.sh. Only whitelisted keys are read,
# and values already set in the environment win.
load_isolation_file() {
  local file=$1 key value
  [[ -f "$file" ]] || return 0
  while IFS='=' read -r key value; do
    case "$key" in
      E2E_PROJECT_PREFIX | E2E_HTTP_PORT | E2E_EDGE_SUBNET | E2E_INTERNAL_SUBNET | SMOKE_PROJECT_PREFIX | \
        SMOKE_HTTP_PORT | SMOKE_EDGE_SUBNET | SMOKE_INTERNAL_SUBNET)
        [[ "$value" =~ ^[A-Za-z0-9./_-]+$ ]] || isolation_fail "invalid value for $key in $file"
        if [[ -z "${!key:-}" ]]; then export "$key=$value"; fi
        ;;
      "" | \#*) ;;
      *) isolation_fail "unexpected key '$key' in $file" ;;
    esac
  done <"$file"
}

# Compose interpolation prefers the shell environment over --env-file: never let a developer's shell
# (e.g. a sourced .env) redirect the isolated stack.
COMPOSE_ISOLATION_UNSET=(-u COMPOSE_PROJECT_NAME -u COMPOSE_FILE -u HTTP_PORT -u EDGE_SUBNET -u EDGE_GATEWAY
  -u NGINX_REAL_IP_FROM -u POSTGRES_PORT -u REDIS_PORT -u PUBLIC_ORIGIN -u INTERNAL_SUBNET -u HOSTDEV_SUBNET
  -u REGISTER_RATE_LIMIT_MAX -u NODE_ENV -u ENABLE_TEST_GAMES -u POSTGRES_USER -u POSTGRES_PASSWORD -u POSTGRES_DB
  -u REDIS_PASSWORD -u BETTER_AUTH_SECRET -u REGISTRATION_MODE -u DATABASE_URL -u REDIS_URL
  -u ROOM_RECONNECT_GRACE_SEC -u ROOM_IDLE_TIMEOUT_MIN
  -u COMPLIANCE_LAUNCH_APPROVED -u RETENTION_MODE -u RETENTION_EXECUTE_POLICIES -u RETENTION_INTERVAL_MIN
  -u DELETION_LEDGER_KEY)
