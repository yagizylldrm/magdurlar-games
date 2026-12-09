# Logging and backups

Status after Phase 6F.1: **implemented in the repository, not deployed and not applied on the production host.** This file covers
logging; backups are in `BACKUP-RUNBOOK.md`.

## What each log holds now

| Source                    | Holds                                                                                                                                                                                        | Change in 6F.1                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| nginx access log (stdout) | time, client address (from `CF-Connecting-IP`), method, **path without query string, room codes as `/oda/-`**, status, bytes, referrer **reduced to its origin**, user agent; `/healthz` off | New `log_format ops`. Room codes work as invitations and appeared in the path and, as a same-origin referrer, on later requests      |
| API (pino, stdout)        | method and path (no query), status, request id, error type/code/frames, ids such as a game session id                                                                                        | Custom serializers: no headers, body, query or client address; database error messages dropped; extra redaction paths as a backstop  |
| Docker `json-file`        | the above plus PostgreSQL and Redis output                                                                                                                                                   | api, migrate, postgres, redis: 10 MB × 5 files each. nginx: **unbounded, on purpose** (below)                                        |
| Better Auth               | library errors only (`level: error`)                                                                                                                                                         | Not changed, not audited line by line                                                                                                |
| PostgreSQL                | server messages; statement parameters are not logged by default                                                                                                                              | Not changed                                                                                                                          |
| Cloudflare                | processes every request before it reaches the host                                                                                                                                           | **Application-side redaction does not change what Cloudflare processes or logs.** Its handling is a legal/vendor matter (DATA-FLOWS) |

Tests: `log-redaction.int.test.ts` (no password, cookie, token, query value or room code in any line, database error
shape, token-like strings removed) and a smoke step that requests `/oda/<code>?invite=..` with a room-code
referrer and checks that no nginx or API log line contains them (`infrastructure/scripts/smoke.sh`).

Hidden game information, export contents and ledger keys are never passed to the logger: the audit of every `log.*`
call (28 sites) found only error objects, ids and event names.

## Two kinds of records (Law 5651)

- **Ordinary operational logs**: API output and the services above. Size rotation only. Size rotation is not a
  retention period.
- **Traffic records Law 5651 may require** (time and address of connections): possibly the nginx access log.
  Whether 5651 applies to this site, which fields, how long and who may read them is **open (question L-8)**. Until it
  is answered:
  - nginx's rotation is **not** enabled (`compose.logging.yaml` is an opt-in file, not used by default);
  - nothing is shortened or deleted, and historical logs on the production host are not touched;
  - if the answer is "yes", copy the access log to its own protected store (owner-only directory, append-only if the
    filesystem supports it, integrity-protected, access limited to named operators) before enabling any rotation.
    Do not ship it to a third party.

Risk of the current state: nginx's log grows without bound unless the host's Docker daemon sets defaults. Check
`/etc/docker/daemon.json` (OPERATOR-CHECKLIST) and watch disk use (`ops-status.sh`).

## Referrers and query strings

The SPA puts the room code in the **path** (`/oda/<code>`); no API URL carries one. Cross-origin requests get only the
origin as referrer (`strict-origin-when-cross-origin`); same-origin requests (assets, API calls) carry the full page
URL, which is why nginx reduces the logged referrer. The page itself loads nothing from other sites (CSP
`default-src 'self'`).

## Docker rotation (default stack)

`compose.yaml` bounds api, migrate, postgres and redis at about 50 MB each. It does not delete anything that exists.
Existing containers pick the setting up when they are recreated (`docker compose up -d`).
