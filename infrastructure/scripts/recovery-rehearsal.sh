#!/usr/bin/env bash
# Full backup-and-recovery rehearsal on an isolated, production-like stack, using the documented operator
# scripts (infrastructure/backup/*). It does not touch the main project or any production resource:
# it builds a fresh compose project, seeds accounts and a finished game, and then:
#   1. backs up with backup.sh;                           2. deletes two accounts and places a legal hold;
#   3. takes a ledger snapshot;                           4. deletes a third account AFTER that snapshot;
#   5. rehearses the restore in a throwaway database;     6. refuses a restore without newer ledger sources;
#   7. restores with the DATABASE AND JOURNAL LOST, from the backup plus off-host copies;
#   8. restores again with the live ledger readable;      9. checks that an unreconciled restore stays closed.
# Needs NODE_ENV=test in the stack so that registration can be opened without legal approval; the code paths
# under test (backup, ledger, restore, maintenance mode) do not depend on it.
set -euo pipefail
cd "$(dirname "$0")/../.."
# shellcheck source=lib/isolation.sh
source infrastructure/scripts/lib/isolation.sh
load_isolation_file .env.isolation
trap heavy_lock_release EXIT
heavy_lock_acquire "recovery-rehearsal"
assert_disk_space

PROJECT=${REHEARSAL_PROJECT:-magdurlar-recov-$(openssl rand -hex 4)}
assert_fresh_project "$PROJECT"
DEFAULTS=$(default_subnets e2e)
EDGE=$(sed -n 's/^EDGE_SUBNET=//p' <<<"$DEFAULTS")
INTERNAL=$(sed -n 's/^INTERNAL_SUBNET=//p' <<<"$DEFAULTS")
assert_subnet_free "$EDGE"
assert_subnet_free "$INTERNAL"
EDGE_GW="${EDGE%.0/24}.1"
PORT=${REHEARSAL_HTTP_PORT:-18082}
assert_port_free "$PORT"
ENV_FILE=$(mktemp)
BACKUPS=$(mktemp -d)
STATE=$(mktemp)
cat >"$ENV_FILE" <<ENVEOF
NODE_ENV=test
PUBLIC_ORIGIN=http://localhost:${PORT}
HTTP_PORT=${PORT}
POSTGRES_USER=recov
POSTGRES_PASSWORD=$(openssl rand -hex 16)
POSTGRES_DB=recov
REDIS_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
REGISTRATION_MODE=open
DELETION_LEDGER_KEY=$(openssl rand -hex 32)
REGISTER_RATE_LIMIT_MAX=1000
GLOBAL_RATE_LIMIT_MAX=3000
EDGE_SUBNET=${EDGE}
EDGE_GATEWAY=${EDGE_GW}
NGINX_REAL_IP_FROM=${EDGE_GW}/32
INTERNAL_SUBNET=${INTERNAL}
ENVEOF
export BACKUP_COMPOSE="env ${COMPOSE_ISOLATION_UNSET[*]} docker compose -p $PROJECT --env-file $ENV_FILE -f compose.yaml -f compose.isolated.yaml"
export BACKUP_DIR="$BACKUPS/store"
COMPOSE=(env "${COMPOSE_ISOLATION_UNSET[@]}" docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f compose.yaml -f compose.isolated.yaml)
cleanup() {
  "${COMPOSE[@]}" down -v --rmi local --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$ENV_FILE" "$BACKUPS" "$STATE"
  heavy_lock_release
}
trap cleanup EXIT

FAILS=0
ok() { printf 'ok    %s\n' "$*"; }
bad() { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }
expect() { # description, actual, expected
  if [[ "$2" == "$3" ]]; then ok "$1"; else bad "$1 (got '$2', wanted '$3')"; fi
}
BASE="http://127.0.0.1:${PORT}"
seed() { bun infrastructure/scripts/lib/recovery-seed.ts "$BASE" "$STATE" "$@"; }
sql() { "${COMPOSE[@]}" exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" \"\$POSTGRES_DB\" -Atc \"$1\""; }
uid() { bun -e 'const s=JSON.parse(await Bun.file(process.argv[1]).text()); console.log(s.users[process.argv[2]].id)' "$STATE" "$1"; }
exists() { sql "SELECT count(*) FROM \\\"user\\\" WHERE id = '$(uid "$1")'"; }
BK=infrastructure/backup
# nginx re-resolves the api container's address every 10 s, so right after a restart it may answer 502 for a moment.
settled() { # command...: run until the answer is not a proxy error (up to 40 s), print it
  local out=""
  for _ in $(seq 1 20); do out=$("$@" 2>/dev/null || true); case "$out" in 502 | 504 | "") sleep 2 ;; *) break ;; esac; done
  echo "$out"
}

echo "== stack"
"${COMPOSE[@]}" up -d --build --wait --wait-timeout 300 >/dev/null
seed seed >/dev/null
for n in alice bob carol dave erin; do expect "$n exists after seeding" "$(exists "$n")" 1; done
GAME_ROWS_BEFORE=$(sql "SELECT count(*) FROM game_session")

echo "== 1. backup"
"$BK/backup.sh" | tail -12
B1=$(ls -1d "$BACKUPS"/store/backup-* | tail -1)
"$BK/verify-backup.sh" "$B1" | tail -4

echo "== 1b. verification and overlap checks"
cp -R "$B1" "$BACKUPS/tampered"
printf 'X' | dd of="$BACKUPS/tampered/database.dump" bs=1 seek=100 conv=notrunc 2>/dev/null
set +e; "$BK/verify-backup.sh" "$BACKUPS/tampered" >/dev/null 2>&1; CODE=$?; set -e
expect "a modified dump fails verification (exit 3)" "$CODE" 3
cp -R "$B1" "$BACKUPS/incomplete"
rm "$BACKUPS/incomplete/ledger.json"
set +e; "$BK/verify-backup.sh" "$BACKUPS/incomplete" >/dev/null 2>&1; CODE=$?; set -e
expect "a backup missing its ledger fails verification (exit 3)" "$CODE" 3
"$BK/backup.sh" >/dev/null 2>&1 &
FIRST=$!
sleep 0.4
set +e; "$BK/backup.sh" >/dev/null 2>&1; CODE=$?; set -e
wait "$FIRST" || true
expect "an overlapping backup is refused (exit 75)" "$CODE" 75
expect "the lock is released afterwards" "$([[ -e "$BACKUPS/store/.lock" ]] && echo held || echo free)" free
echo "== 2. deletions and a hold after the backup"
seed delete alice >/dev/null
seed delete dave >/dev/null
sql "INSERT INTO legal_hold (id, \\\"subjectType\\\", \\\"subjectId\\\", reference) VALUES (gen_random_uuid(), 'USER', '$(uid carol)', 'rehearsal-case')" >/dev/null
echo "== 3. ledger snapshot (off-DB copy)"
"$BK/ledger-snapshot.sh"
echo "== 4. one more deletion after that snapshot"
seed delete erin >/dev/null
SNAP="$BACKUPS/store/ledger/ledger-latest.json"
JOURNAL_COPY="$BACKUPS/journal-final.jsonl"
"${COMPOSE[@]}" exec -T api cat /var/lib/magdurlar/ledger/deletions.jsonl >"$JOURNAL_COPY"
expect "erin is not in the snapshot but is in the journal copy" "$(grep -c . "$JOURNAL_COPY")" "$(( $(grep -c '"t":"deletion"' "$JOURNAL_COPY") + $(grep -c '"t":"checkpoint"' "$JOURNAL_COPY") ))"
expect "three accounts are deleted now" "$(sql "SELECT count(*) FROM account_deletion")" 3

echo "== 5. rehearsal in a throwaway database"
"$BK/rehearse-restore.sh" "$B1" --ledger "$SNAP" --journal "$JOURNAL_COPY" | tee "$BACKUPS/rehearsal.txt" | tail -16
grep -q "PASSED" "$BACKUPS/rehearsal.txt" && ok "rehearsal passed" || bad "rehearsal failed"

echo "== 6. destroy the database and the journal (host loss), then refuse a restore with no newer source"
"${COMPOSE[@]}" stop api >/dev/null
"${COMPOSE[@]}" run --rm --no-deps -T api rm -f /var/lib/magdurlar/ledger/deletions.jsonl
sql_postgres() { "${COMPOSE[@]}" exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c \"$1\""; }
sql_postgres 'DROP DATABASE "recov" WITH (FORCE)' >/dev/null
set +e; "$BK/restore.sh" "$B1" --confirm-replace-database --no-holds-register >"$BACKUPS/refused.txt" 2>&1; CODE=$?; set -e
expect "restore without newer ledger sources is refused (exit 4)" "$CODE" 4
sql_postgres 'CREATE DATABASE "recov"' >/dev/null || true

echo "== 6b. a restore without any statement about the hold register is refused (exit 2)"
set +e; "$BK/restore.sh" "$B1" --confirm-replace-database --ledger "$SNAP" >/dev/null 2>&1; CODE=$?; set -e
expect "restore without --holds-register or --no-holds-register is refused" "$CODE" 2

echo "== 7. restore from the backup plus off-host ledger and journal copies, with the independent hold register"
newid() { bun -e 'console.log(crypto.randomUUID())'; }
cat >"$BACKUPS/register.json" <<REG
{"holds":[{"id":"$(newid)","subjectType":"USER","subjectId":"register-rehearsal-subject","reference":"register-only-case","createdAt":"$(date -u +%Y-%m-%dT%H:%M:%S.000Z)","releasedAt":null}]}
REG
set +e; "$BK/restore.sh" "$B1" --confirm-replace-database --holds-register "$BACKUPS/register.json" --ledger "$SNAP" --journal "$JOURNAL_COPY" --max-age-hours 1 >"$BACKUPS/restore-b.txt" 2>&1; CODE=$?; set -e
tail -5 "$BACKUPS/restore-b.txt"
expect "restore B finished reconciled (exit 0)" "$CODE" 0
for n in alice dave erin; do expect "$n is deleted again (restore B)" "$(exists "$n")" 0; done
for n in bob carol; do expect "$n still exists (restore B)" "$(exists "$n")" 1; done
expect "the register-only hold (placed after every snapshot) is applied" "$(sql "SELECT count(*) FROM legal_hold WHERE reference = 'register-only-case' AND \\\"releasedAt\\\" IS NULL")" 1
expect "the legal hold is back" "$(sql "SELECT count(*) FROM legal_hold WHERE reference = 'rehearsal-case' AND \\\"releasedAt\\\" IS NULL")" 1
expect "the finished game is still there" "$(sql "SELECT count(*) FROM game_session")" "$GAME_ROWS_BEFORE"
expect "no restored session is valid" "$(sql "SELECT count(*) FROM session WHERE \\\"expiresAt\\\" > now() AT TIME ZONE 'utc'")" 0

echo "== 8. restore again with the live ledger readable (deletions after the backup come from the live sources)"
"${COMPOSE[@]}" up -d api >/dev/null
set +e; "$BK/restore.sh" "$B1" --confirm-replace-database --no-holds-register >"$BACKUPS/restore-a.txt" 2>&1; CODE=$?; set -e
tail -4 "$BACKUPS/restore-a.txt"
expect "restore A finished reconciled (exit 0)" "$CODE" 0
for n in alice dave erin; do expect "$n is deleted again (restore A)" "$(exists "$n")" 0; done

echo "== 9. an unreconciled restore keeps the site closed"
"${COMPOSE[@]}" run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts mark-restore-pending "rehearsal gate check" >/dev/null
"${COMPOSE[@]}" up -d api >/dev/null 2>&1 || true
for _ in $(seq 1 30); do curl -s -o /dev/null "$BASE/api/health/live" && break; sleep 1; done
expect "registration answers 503 while the restore is unreconciled" "$(settled seed register-probe)" 503
expect "login answers 503 too" "$(settled seed login bob)" 503
"${COMPOSE[@]}" stop api >/dev/null
"${COMPOSE[@]}" run --rm --no-deps -T api bun apps/api/src/privacy/ledger-cli.ts reconcile - --accept-stale <"$B1/ledger.json" | tail -1
"${COMPOSE[@]}" restart api >/dev/null
"${COMPOSE[@]}" up -d --wait api >/dev/null
expect "after reconciliation the API serves again" "$(settled seed login bob)" 200
expect "a deleted account cannot sign in" "$(settled seed login alice)" 401

echo "== 10. a register hold protects an account the journal lists as deleted: it is NOT erased, the restore reports it (exit 3)"
cat >"$BACKUPS/register2.json" <<REG
{"holds":[{"id":"$(newid)","subjectType":"USER","subjectId":"$(uid erin)","reference":"register-erin","createdAt":"$(date -u +%Y-%m-%dT%H:%M:%S.000Z)","releasedAt":null}]}
REG
set +e; "$BK/restore.sh" "$B1" --confirm-replace-database --holds-register "$BACKUPS/register2.json" >"$BACKUPS/restore-c.txt" 2>&1; CODE=$?; set -e
tail -3 "$BACKUPS/restore-c.txt"
expect "restore with a register hold on a listed account exits 3 (held, not erased)" "$CODE" 3
expect "erin still exists because the register held her before any erasure" "$(exists erin)" 1

echo
if ((FAILS > 0)); then echo "RECOVERY REHEARSAL FAILED ($FAILS check(s))"; exit 1; fi
echo "RECOVERY REHEARSAL PASSED"
