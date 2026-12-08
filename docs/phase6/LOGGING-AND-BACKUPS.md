# Phase 6B — Logging and backup design (for Phase 6F)

Design only. No log, Docker, Kopia or production setting was changed.

## Current state (from the repository)

| Source                                   | Holds                                                                                                                                                      | Rotation                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| nginx access log (image default, stdout) | Client IP (from `CF-Connecting-IP`), time, path including `/oda/<room code>`, referrer, user agent; `/healthz` off                                         | None set                                                                                 |
| API (pino, stdout)                       | Request lines with URL and client address; cookie, authorization and set-cookie redacted; error objects, which can carry query values such as ids or names | None set                                                                                 |
| Docker `json-file`                       | The two above, PostgreSQL and Redis output                                                                                                                 | `compose.yaml` sets no `max-size`; unless the host daemon does, files grow without limit |
| PostgreSQL dumps and `.env` copies       | Everything, including secrets                                                                                                                              | Made by hand before releases; no schedule, encryption or expiry recorded                 |

Whether Kopia to R2 includes this application is unverified.

## Proposed changes

1. **Room codes in logs.** nginx `map $uri $log_uri` that turns `/oda/<code>` into `/oda/-`, and a `log_format` using `$log_uri`, no query string, referrer reduced to its origin. API requests carry no room code in the URL.
2. **Secrets and hidden information.** Keep header redaction; never log request bodies, socket payloads, game state or events. Replace raw error serialisation for database errors with code and model name.
3. **Growth.** `logging: { driver: json-file, options: { max-size: "10m", max-file: "5" } }` per service. Size rotation is not a retention period; a 30-day limit needs time-based collection (journald with `MaxRetentionSec`).
4. **Two kinds of records.** Operational logs (proposed 30 days) separate from any traffic records Law 5651 may require, which would need their own store, integrity protection, period and restricted access. Whether 5651 applies and with what period is open (L-8). **Do not shorten or delete anything until it is answered.**
5. **Access.** Logs and backups readable only by named operators on the host; no log shipping to third parties.
6. **Backups.** Encrypt before they leave the host (Kopia does; confirm the repository password is stored apart from the host), `chmod 600` local dumps, `.env` copies kept apart from dumps, a written expiry for dumps and for monthly and annual snapshots. Long-lived snapshots keep deleted accounts for as long as they live; say so in the privacy notice. R2 is a transfer abroad (DATA-FLOWS T3).
7. **Restores.** Follow MIGRATION-RECOVERY "Restoring a backup": export the ledger first, replay before opening the site.
