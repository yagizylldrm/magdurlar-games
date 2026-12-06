#!/usr/bin/env bash
# Development compose wrapper behind `bun run dev` and `bun run services`.
# In the main checkout it behaves exactly like `docker compose -f compose.yaml -f compose.dev.yaml`.
# In a linked Git worktree it refuses to run unless .env (or the environment) names a dedicated
# COMPOSE_PROJECT_NAME, so a worktree can never recreate or reconfigure the main "magdurlar" stack.
set -euo pipefail
cd "$(dirname "$0")/../.."

git_dir=$(git rev-parse --git-dir 2>/dev/null || echo .git)
common_dir=$(git rev-parse --git-common-dir 2>/dev/null || echo .git)
if [[ "$(cd "$git_dir" && pwd -P)" != "$(cd "$common_dir" && pwd -P)" ]]; then
  # The name comes from this worktree's .env only; an inherited variable may not point at another stack.
  project=""
  if [[ -f .env ]]; then
    project=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env | tail -n 1)
  fi
  if [[ -n "${COMPOSE_PROJECT_NAME:-}" && "${COMPOSE_PROJECT_NAME}" != "$project" ]]; then
    echo "refusing: COMPOSE_PROJECT_NAME in the environment differs from this worktree's .env" >&2
    exit 1
  fi
  for arg in "$@"; do
    case "$arg" in
      -p | -p* | --project-name | --project-name=*)
        echo "refusing: the project name is fixed by this worktree's .env" >&2
        exit 1
        ;;
    esac
  done
  if [[ -z "$project" || "$project" == "magdurlar" ]]; then
    echo "refusing: this is a linked worktree without its own COMPOSE_PROJECT_NAME." >&2
    echo "run: bun run worktree:env <track>   (see docs/phase2/PLAN.md §7)" >&2
    exit 1
  fi
  # Worktree stacks pin every network to the track's fixed subnets (lib/subnets.ts).
  if ! grep -q '^INTERNAL_SUBNET=' .env 2>/dev/null || ! grep -q '^HOSTDEV_SUBNET=' .env 2>/dev/null; then
    echo "refusing: .env has no INTERNAL_SUBNET/HOSTDEV_SUBNET; run: bun run worktree:env <track> --refresh-network" >&2
    exit 1
  fi
  # Pass the validated name explicitly: an exported empty COMPOSE_PROJECT_NAME would otherwise make Compose fall back to "magdurlar".
  exec env -u COMPOSE_PROJECT_NAME -u COMPOSE_FILE docker compose -p "$project" -f compose.yaml -f compose.dev.yaml -f compose.isolated.yaml -f compose.dev.isolated.yaml "$@"
fi
exec docker compose -f compose.yaml -f compose.dev.yaml "$@"
