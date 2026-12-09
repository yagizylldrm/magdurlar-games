# Phase 6F.1 — Security hardening

Engineering design and decisions, not legal advice and not a GDPR or KVKK certification. Nothing here was deployed.

## 1. Sign-in rate limiting

### Threat model

| Attacker                    | Goal                                           | Before 6F.1                                                                                             | Now                                                                                                                                                                                                                                |
| --------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One machine, one account    | Guess a password                               | 10 attempts per 15 minutes per **name**                                                                 | 5 per 15 minutes per (address, name)                                                                                                                                                                                               |
| One machine, many accounts  | Credential stuffing                            | Only the route's 10 per minute per address                                                              | 40 attempts per 15 minutes per address, in addition                                                                                                                                                                                |
| Many addresses, one account | Distributed guessing                           | Same shared counter                                                                                     | 30 attempts per hour at the account; beyond it, addresses that never signed in to the account are refused                                                                                                                          |
| Anyone                      | **Keep the owner locked out** (the 6D finding) | One stranger could exhaust the name's budget indefinitely, and the owner, from any address, was refused | A stranger exhausts only their own address's budget. The owner is refused only while distributed guessing exceeds 30 per hour **and** the owner signs in from an address that has not signed in to the account in the last 30 days |
| Anyone                      | Learn which names exist                        | Equal responses                                                                                         | Unchanged: names that do not exist are counted and answered exactly like names that do                                                                                                                                             |

### Layers (`apps/api/src/auth/login-guard.ts`)

Counted before the password is checked, in one Redis transaction:

1. **Route limit** (Fastify, per address, unchanged): 10 per minute.
2. **Source**: `rl:login-src:<hmac(address scope)>`, 40 per 15 minutes. Never refunded, so an attacker's own valid account cannot top it up.
3. **Pair**: `rl:login-pair:<hmac(name, address scope)>`, 5 per 15 minutes. A correct password clears it.
4. **Account**: `rl:login-acct:<hmac(name)>`, 30 per hour. A correct password clears it. Over the ceiling, only **known** addresses pass (and then still face their pair budget).
5. **Known addresses**: `rl:login-known:<hmac(name)>`, a sorted set of address hashes, at most 20, each remembered 30 days, the key expires 30 days after the last success.

Address scope is the IPv4 address or the IPv6 **/64** (a subscriber normally owns a /64, so rotating host bits does not help); IPv4-mapped IPv6 is IPv4; anything unparseable shares one bucket. Keys are HMACs (key derived from `BETTER_AUTH_SECRET`), so Redis holds no raw name, address or password. Every key has a TTL; there is no permanent lock. Redis failure fails closed (sign-in is refused with the same generic error). Rotating `BETTER_AUTH_SECRET` resets all counters, which is harmless.

Why not just drop the account scope: a distributed attacker would then face only the 40 per address, so the account ceiling is what slows many-address guessing. Why the "known address" exception: it is what stops the ceiling from being a lock-out tool against someone who signs in from their usual place. Trade-off, stated plainly: an owner on a **new** device or network during an active distributed attack waits for the window (at most one hour) or signs in from a known address. Shared NATs that make more than 40 sign-in attempts per 15 minutes are slowed; for a small game site this is accepted.

### Trusted proxy

`TRUST_PROXY=true` is for the compose stack only: nginx replaces `X-Forwarded-For` with the connection address after `real_ip_header CF-Connecting-IP` from the tunnel's gateway only (`NGINX_REAL_IP_FROM`). Anything else that can reach the API container can forge the header, which is why the API is on the `edge` network only for nginx. With `TRUST_PROXY=false` a forged header is ignored (tested). The tunnel gateway value must be checked on the production host (OPERATOR-CHECKLIST).

### Reauthentication (sensitive actions)

Per session 5 per 15 minutes (unchanged); account-wide 20 per hour (unchanged); **new**: per session 8 per hour. One stolen cookie can now burn at most 8 of the 20 account attempts, so it cannot exhaust the budget the owner's other sessions need; exhausting it takes three sessions. Signing in with the password still clears the account counter (the owner's way back). Nothing was raised. A cookie thief still cannot read the password; they get a bounded number of guesses.

## 2. Session and socket correctness

| Item                                          | Result                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session refresh versus revocation             | Tested under concurrency: 12 parallel reads of an aging session against a logout, five rounds. Outcomes were only 200/401, no 5xx, the logout succeeded, the session never reappeared, and every cookie the readers were handed was refused afterwards. Refresh is an `UPDATE` of an existing row, so it cannot recreate a deleted one; the worst case is a `Set-Cookie` for a dead session, which is harmless. **Closed, no code change.** |
| Revoked sessions authorize nothing            | Every HTTP request and socket handshake resolves the session from PostgreSQL (no cookie cache); sockets re-check on every private send. Tested: export, socket action and new handshake all refused after the row is deleted                                                                                                                                                                                                                |
| Password change                               | One transaction ends every session and replaces the credential; the changing tab gets one replacement cookie and its socket is closed as a transport close (reconnects with the new cookie), other devices receive `session:ended`. Tested, including two simultaneous changes (one wins, the other is refused, one session remains) and a change racing "revoke others"                                                                    |
| UI socket retry after a password change       | The one-shot retry was guarded by a ref shared by all runs of the effect. It is now bound to its own run (`active`), so a retry scheduled by an earlier run cannot act for a later one. Not covered by a browser test; the code path is a four-line guard                                                                                                                                                                                   |
| Counter recreated after deletion (6D finding) | Reauthentication, export and username-change reserve first and look the session up second, and remove their counter when the session is gone. An erasure that commits later clears the counters itself. Session-keyed counters are cleared at erasure too. Tested: no `rl:reauth*`, `rl:export`, `rl:username` or `rl:login-acct/known` key remains. What can remain: pair/source login counters (opaque hashes, at most 15 minutes)        |
| Deleted accounts                              | Cannot reconnect (handshake refused), cannot sign in, leave no rows. Tested                                                                                                                                                                                                                                                                                                                                                                 |
| Concurrent sensitive operations               | Sign-in, password change, session revocation per account run in one keyed queue; erasure locks the account row and the session row                                                                                                                                                                                                                                                                                                          |

Single API instance is assumed (the keyed queue and the in-memory rotation set are per process); nothing distributed was added.

## 3. Logging

See `LOGGING-AND-BACKUPS.md`. Summary: API logs carry method and path only (no query string, headers, body or client address; room codes cut), errors by type and code (database error messages dropped), nginx's access log drops query strings and room codes and reduces the referrer to its origin, ordinary services have bounded rotation, nginx deliberately does not.

## 4. Restore safety

See `BACKUP-RUNBOOK.md`. Summary: deletions are journaled on their own volume with authenticated lines; ledger snapshots are signed; a restore must be reconciled; until then the API answers 503 to everything but health, refuses sockets, and cannot take a registration. An older database that contains an account the journal says was deleted is refused at start even if nobody ran the restore procedure.

## 5. Registration gates (verified)

- Production registration opens only with approved legal documents, a valid operator file, `COMPLIANCE_LAUNCH_APPROVED=true`, **and now a set `DELETION_LEDGER_KEY`** (tests in `env.test.ts`).
- Draft legal policies cannot open it (6D tests, unchanged).
- A restored, unreconciled database answers 503 everywhere, including registration (tested, and in the Docker rehearsal).
- Retention stays dry-run by default; nothing in 6F.1 executes it.
- Existing users keep access to privacy controls (6D tests, unchanged).
- No analytics, tracking, email or new processor was added.

## 6. Remaining findings and residual risk

| Finding                                                                        | Status                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner on a new device is refused during a distributed attack above 30 per hour | Accepted: bounded to one hour, no permanent lock, known addresses unaffected                                                                                                                            |
| Shared NAT above 40 sign-in attempts per 15 minutes                            | Accepted                                                                                                                                                                                                |
| Pair/source login counters survive an erasure for up to 15 minutes             | Accepted: opaque hashes                                                                                                                                                                                 |
| Hold changes are not journaled (only deletions)                                | Open: holds travel in the signed ledger snapshot; take one after every hold change. Holds placed after the last snapshot and lost with the database must come from the case register (counsel question) |
| The journal is only as good as its off-host copies                             | Open: needs the frequent off-host copy (BACKUP-RUNBOOK); a host loss loses what was not copied                                                                                                          |
| Boot-time resurrection check runs at start only                                | Accepted: a restore requires restarting the API anyway                                                                                                                                                  |
| Better Auth's own error logger writes to the console at `error` level          | Not changed; it logs library errors, no request bodies were found, but it was not audited line by line                                                                                                  |
| Postgres and Redis logs were not changed                                       | Defaults log no statement parameters; not otherwise audited                                                                                                                                             |
