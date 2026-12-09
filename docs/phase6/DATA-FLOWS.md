# Phase 6A — Data flows and international transfers

Status: **planning draft**. Built from the repository (`compose.yaml`, `infrastructure/nginx/*`, `docs/DEPLOYMENT.md`, `docs/ARCHITECTURE.md`). The production host, Cloudflare account and backup setup were **not** inspected; facts marked "owner to confirm" come from the task brief or are unknown.

## Infrastructure facts supplied by the owner (2026-12-08, not independently inspected)

- The production host is a privately operated home server located in Türkiye.
- Production PostgreSQL and Redis run in Docker on it; Cloudflare Tunnel exposes `games.magdurlar.dev`.
- Production runs Phase 5 at `dd47a9c`.
- PostgreSQL dumps and protected environment backups were made before earlier releases.
- The production host has an existing Kopia backup setup that uses Cloudflare R2. **Whether Mağdurlar Games data is included is unverified.** Its retention may keep long-lived monthly and annual snapshots.

A database in Türkiye does **not** mean all data stays in Türkiye: Cloudflare processes all traffic, and R2 may hold backups.

## 1. Production topology (from the repository)

```text
 Player browser (anywhere)
   │  HTTPS + WebSocket (TLS terminated by Cloudflare)
   ▼
 Cloudflare edge (Cloudflare, Inc.; nearest PoP, worldwide)  ── sees: IP, UA, cookies, request bodies
   │  Cloudflare Tunnel (outbound connection opened by cloudflared on the host)
   ▼
 Production host (a privately operated home server in Türkiye)
   cloudflared ──► 127.0.0.1:${HTTP_PORT}
                     │
                     ▼
                   nginx (container, edge network)  ── access log: IP (CF-Connecting-IP), URL, UA
                     │  /api, /socket.io  (X-Real-IP set from the real client IP)
                     ▼
                   api (Bun, Fastify, Socket.IO)    ── app log: IP, URL; sessions: IP, UA
                     │  internal network only
                     ├──► postgres 18 (volume pgdata)      accounts, sessions, rooms, games
                     └──► redis 8 (volume redisdata, AOF)  rate-limit counters
 Backups: manual pg_dump to a host file (docs/DEPLOYMENT.md). Remote copy (Kopia/R2 or other): owner to confirm.
 Maintainers: SSH or console access to the host from wherever they are (owner to confirm).
```

Evidence: Cloudflare Tunnel and loopback binding — `compose.yaml` (nginx `ports: 127.0.0.1:${HTTP_PORT}:8080`), `.env.example` (`HTTP_PORT`, `NGINX_REAL_IP_FROM`), `infrastructure/nginx/default.conf.template:6-8`; internal network — `compose.yaml` (`internal: internal: true`); D10 in `docs/DECISIONS.md`.

## 2. Flow catalogue

| Flow | Trigger                      | Data                                                   | Path                                     | Stored at                                                             |
| ---- | ---------------------------- | ------------------------------------------------------ | ---------------------------------------- | --------------------------------------------------------------------- |
| F1   | Page load                    | IP, UA, URL (incl. `/oda/<code>`), referer             | Browser → CF → nginx                     | nginx log; Cloudflare                                                 |
| F2   | Register                     | username, display name, **plaintext password**, IP, UA | Browser → CF → nginx → API → Postgres    | `user`, `account` (hash), `session` (IP, UA); rate-limit key (IP)     |
| F3   | Login                        | username, **plaintext password**, IP, UA               | as F2                                    | `session`; `rl:login:<username>`; `rl:http:*`                         |
| F4   | Authenticated HTTP           | cookie (token), IP                                     | as F2                                    | app log (IP, URL); sliding session refresh                            |
| F5   | Socket.IO handshake + events | cookie, IP, UA, room/game actions                      | Browser → CF → nginx → API               | `room_member`, `game_session`, `game_event`; nginx log (polling URLs) |
| F6   | Game state push              | per-player projection (own hand), public state         | API → nginx → CF → that player's browser | Browser memory only                                                   |
| F7   | Lobby/room broadcast         | room names, display names, usernames, online state     | API → all subscribed authenticated users | Browser memory only                                                   |
| F8   | Preference change            | prefs                                                  | Browser only                             | `localStorage`                                                        |
| F9   | Backup                       | full database dump                                     | Postgres → host file (→ remote?)         | Host disk (→ remote, owner to confirm)                                |
| F10  | Maintainer access            | any                                                    | Maintainer device → host                 | Maintainer device (if they copy data)                                 |
| F11  | CI                           | test data only                                         | GitHub Actions                           | GitHub (7 days on failure)                                            |

## 3. Recipients and roles

| Recipient                                | Role (proposed, legal review)                                                                     | Data                              | Contract today                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Cloudflare, Inc. (and subprocessors)     | Processor for proxy/tunnel; independent controller for parts of its own security and network data | All traffic in transit; edge logs | Owner to confirm whether the Customer DPA applies to the account (it is normally incorporated into the self-serve terms) |
| Host provider for the production host    | Processor if a third party runs the hardware or VM; none if the owner runs their own machine      | Everything at rest                | Unknown                                                                                                                  |
| Remote backup storage (e.g. R2), if used | Processor                                                                                         | Encrypted or plaintext dumps      | Unknown                                                                                                                  |
| GitHub                                   | Not a recipient of user data                                                                      | Source code only                  | n/a                                                                                                                      |
| Other players                            | Not recipients in the legal sense, but see display names, room names, online state                | F7                                | Terms of Service                                                                                                         |

## 4. International transfers

**Do not assume self-hosting in Türkiye removes transfers.** Even with the database in Türkiye, these transfers exist or may exist:

| #   | Transfer                                                                                                                   | Status                         | KVKK Art. 9                                                                                                                                                                                                                                                                                                            | GDPR Chapter V (if GDPR applies)                                                                                                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | Cloudflare edge processes Turkish users' traffic at PoPs that may be outside Türkiye, and Cloudflare, Inc. is a US company | **Confirmed** (architecture)   | Needs a safeguard. No KVKK adequacy decision found. Options: KVKK standard contract (controller → processor) signed with Cloudflare and notified to the Authority within 5 business days; or an alternative counsel accepts. **Cloudflare's DPA does not visibly include the KVKK standard contract — blocker** (L-6). | Onward transfer from a GDPR-subject controller (in Türkiye) to Cloudflare, Inc. (US). Cloudflare DPA v6.4 offers EU SCCs (modules 2 and 3) and the UK Addendum; check Cloudflare's EU-US Data Privacy Framework status (L-7). |
| T2  | EU/UK users' data collected by a Turkish controller                                                                        | Conditional (GDPR applies)     | n/a                                                                                                                                                                                                                                                                                                                    | Direct collection from the data subject is not a "transfer" (EDPB Guidelines 05/2021). GDPR still applies in full via Art. 3(2).                                                                                              |
| T3  | Remote backups (Kopia/R2 or other)                                                                                         | Owner to confirm               | If the storage is outside Türkiye or run by a foreign provider: same as T1. Cloudflare R2 can be pinned to an EU jurisdiction, which still is a transfer under KVKK.                                                                                                                                                   | As T1. Client-side encryption with keys the provider never holds reduces risk but does not remove the transfer analysis.                                                                                                      |
| T4  | Maintainers accessing production from abroad                                                                               | Owner to confirm               | Remote access from another country is likely a transfer (data is displayed or copied there). Document who, from where.                                                                                                                                                                                                 | Same reasoning for the GDPR-subject data.                                                                                                                                                                                     |
| T5  | Host provider abroad or a foreign cloud for the production host                                                            | Owner to confirm               | If the host is not in Türkiye, every row is transferred.                                                                                                                                                                                                                                                               | Same.                                                                                                                                                                                                                         |
| T6  | Cloudflare edge logs and analytics                                                                                         | Confirmed (Cloudflare default) | Covered by the T1 safeguard if Cloudflare acts as processor; Cloudflare's own controller processing is covered by its privacy policy.                                                                                                                                                                                  | Same.                                                                                                                                                                                                                         |

Not inspected and not changed: Cloudflare dashboard, DPA acceptance, Data Localization Suite (enterprise add-on), Zero Trust log settings, R2 buckets. No vendor setting was touched.

### Transfer risk reduction (engineering, owner to approve)

1. Keep Cloudflare **but** treat it as a disclosed processor in the notices, sign or confirm the DPA, and resolve the KVKK safeguard before the international launch. This is the realistic path; removing Cloudflare would expose the home/host IP and lose DDoS protection.
2. Encrypt backups client-side before any off-host copy (RETENTION-PROPOSAL §5).
3. Do not use Cloudflare products that add data (Web Analytics beacon, Zaraz, RUM) without a new review.
4. Record maintainer access locations; prefer access via the tunnel/VPN from Türkiye where practical (owner decision).

## 5. Data flows that must not change in Phase 6

- Raw game state never leaves the API (SECURITY.md). Exports reuse projections.
- Identity only from the server session.
- No new third-party script, font, CDN, analytics or tracking endpoint. CSP stays `'self'`.

Sources: [Cloudflare Customer DPA v6.4](https://cf-assets.www.cloudflare.com/slt3lc6tev37/1TTgT35GoUNlKZYGuKWBFy/4e7dfc8cf402419a9b1cf624291fc69f/cloudflare_customer_dpa-v6.4_april_3_2026.pdf); [Cloudflare privacy policy](https://cloudflare.com/policies/privacy/); [Cloudflare Tunnel observability](https://developers.cloudflare.com/tunnel/observability/); [KVKK — Yurt Dışına Aktarım](https://www.kvkk.gov.tr/Icerik/2053/Yurtdisina-Aktarim).
