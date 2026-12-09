# Secret management

Engineering guidance for the owner of the deployment. No production secret was generated, read, rotated or stored
while preparing this document. Secrets never go in the repository, in chat, in `docker compose config` output that
is shared, in logs, or in the same backup as the data they protect.

Generate with `openssl rand -hex 32` unless stated. Keep two copies in two places you control (a password manager
and an offline copy), neither on the same disk as the backups.

| Secret | Used for | Where it lives | Mode | If lost | If exposed | Rotation |
| --- | --- | --- | --- | --- | --- | --- |
| `BETTER_AUTH_SECRET` | signs session cookies and derives the login-limiter keys | `/srv/magdurlar-games/.env` | 600, owner only | every session is invalid (users sign in again); nothing else is lost | an attacker can forge session cookies: **rotate at once** and revoke sessions | Change the value, restart the API. All users are signed out; limiter counters reset. Safe at any time |
| `POSTGRES_PASSWORD` | database user. Only matters on first volume creation | `.env` | 600 | if the volume exists, the password is inside it, not in `.env`: recover by `ALTER USER`, not by recreating | database access from the compose network only (not published); treat as a database compromise if exposed beyond that | `ALTER USER ... PASSWORD` inside the container, then change `.env` and recreate the API and migrate services. Change `DATABASE_URL` accordingly |
| `REDIS_PASSWORD` | Redis `requirepass` | `.env` | 600 | restart Redis with a new value; only counters are lost | counters could be reset or read | Change `.env`, recreate redis and api. No data to migrate |
| `DELETION_LEDGER_KEY` | authenticates the deletion journal and ledger snapshots; hashes user ids into the ledger | `.env` **and** a separate offline copy | 600 | **See "Lost ledger key"** in `BACKUP-RUNBOOK.md`: existing entries can no longer be verified or matched | an attacker could forge a ledger file that deletes accounts when replayed, or learn whether a known user id was deleted | **Do not rotate while any backup, ledger file or journal made with it exists.** No rotation procedure was built or rehearsed. A new key epoch is a deliberate decision (BACKUP-RUNBOOK) |
| Cloudflare Tunnel credentials / token | lets `cloudflared` serve the hostname | wherever the existing tunnel keeps it (not part of this repository) | as Cloudflare documents | the site is unreachable until a new tunnel token is issued | an attacker can run a tunnel for your hostname: rotate the tunnel token in Cloudflare | Cloudflare dashboard; not touched by this project |
| Backup repository credentials (Kopia password, R2 keys) | encrypt and write offsite copies | the existing Kopia configuration | as Kopia documents | **the snapshots cannot be decrypted**: keep the repository password offline | snapshots readable or deletable: rotate the R2 keys, change the repository password | Per Kopia/Cloudflare documentation; out of scope here |

## Rules

1. `.env` is mode 600, owned by the deploying user, excluded from every backup source (`BACKUP-RUNBOOK` lists what is
   not included). Check with `ls -l /srv/magdurlar-games/.env`.
2. **Never put `DELETION_LEDGER_KEY` in the same snapshot, archive or bucket as `ledger.json`, the journal or the
   dumps.** The key authenticates them; together they let whoever steals the snapshot forge or learn from them.
3. Backups hold personal data and legal-hold data. Encrypt them wherever they leave the host (Kopia does).
4. Rotating `BETTER_AUTH_SECRET` after any suspected exposure is cheap and should be the first reflex
   (`INCIDENT-RESPONSE.md`).
5. The first production start refuses to open registration without the ledger key (`env.ts`); a missing key is a
   configuration error shown by `ops-status.sh`, not a silent degradation.
6. Do not paste secrets into issue trackers, chat or commit messages; screenshots of `.env` count.
7. This file lists where secrets belong, not their values. Keep the offline inventory (which secret, where the copies
   are, when last verified) outside the repository.
