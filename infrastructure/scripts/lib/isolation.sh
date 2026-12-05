# shellcheck shell=bash
# Isolation preflight shared by smoke.sh and e2e.sh (sourced, not executed). Every check aborts the
# calling script before anything is created, so cleanup (down -v) can only ever hit resources the run made.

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

# The edge subnet must not overlap any existing Docker network (other stacks, other worktrees).
assert_subnet_free() {
  local subnet=$1 existing
  [[ "$subnet" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.0/24$ ]] || isolation_fail "edge subnet must be an x.y.z.0/24 CIDR, got '$subnet'"
  existing=$(docker network inspect $(docker network ls -q) --format '{{range .IPAM.Config}}{{.Subnet}} {{end}}') ||
    isolation_fail "cannot inspect docker networks"
  bun "$(dirname "${BASH_SOURCE[0]}")/subnet-overlap.ts" "$subnet" <<<"$existing" || isolation_fail "edge subnet $subnet is taken"
}

# Loads per-worktree test isolation settings written by worktree-env.sh. Only whitelisted keys are read,
# and values already set in the environment win.
load_isolation_file() {
  local file=$1 key value
  [[ -f "$file" ]] || return 0
  while IFS='=' read -r key value; do
    case "$key" in
      E2E_PROJECT_PREFIX | E2E_HTTP_PORT | E2E_EDGE_SUBNET | SMOKE_PROJECT_PREFIX | SMOKE_HTTP_PORT | SMOKE_EDGE_SUBNET)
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
  -u NGINX_REAL_IP_FROM -u POSTGRES_PORT -u REDIS_PORT -u PUBLIC_ORIGIN)
