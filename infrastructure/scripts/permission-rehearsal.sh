#!/usr/bin/env bash
# Rehearses the production host permission model in an isolated, throwaway Linux container (Debian): a root-owned versioned
# install of this working tree, an unprivileged operator (uid 1000, not in any docker group), tamper detection,
# group-readable backup output, and the systemd unit files checked with systemd-analyze. Nothing on the host is
# touched; the container is removed at the end. Needs Docker and network (apt) once per run.
#
#   infrastructure/scripts/permission-rehearsal.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
# shellcheck source=lib/isolation.sh
source infrastructure/scripts/lib/isolation.sh
trap heavy_lock_release EXIT
heavy_lock_acquire "permission-rehearsal"
assert_disk_space

NAME="mgperm-$(openssl rand -hex 4)"
TMP=$(mktemp -d)
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$TMP"; heavy_lock_release; }
trap cleanup EXIT
assert_fresh_project "$NAME" 2>/dev/null || true

# The working tree as a release tarball: tracked and new files, never ignored ones.
git ls-files -co --exclude-standard | grep -v '^\.claude/\|^graphify-out/' | while read -r f; do [[ -f "$f" ]] && echo "$f"; done >"$TMP/files"
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$TMP/release.tar.gz" -T "$TMP/files"
git rev-parse HEAD >"$TMP/commit"
cp infrastructure/ops-install/magdurlar-release infrastructure/systemd/backup.env.example infrastructure/scripts/lib/permission-rehearsal-inner.sh "$TMP/"
chmod -R a+rX "$TMP"

docker run --rm --name "$NAME" -v "$TMP:/rehearsal:ro" debian:bookworm-slim bash -c '
  set -e
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq >/dev/null
  apt-get install -y -qq --no-install-recommends systemd procps curl diffutils findutils util-linux xz-utils >/dev/null 2>&1
  bash /rehearsal/permission-rehearsal-inner.sh
'
