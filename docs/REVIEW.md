# Review scope

Reviewer: Codex. Read this file, inspect `git diff <base>..<target>` and the surrounding code you need. **Do not modify files.**

## Output format

- Findings only, most severe first. Each finding: **severity** (critical/high/medium/low), **file:line**, a **concrete failure scenario**, and a **minimal fix**.
- Prioritize actionable defects (security, correctness, concurrency, data loss, missing tests) over style.
- Stay under ~700 words unless an important finding needs more. If there are no findings in a category, say so in one line.

## Checkpoint 2 — M2 authentication + M3 lobby (effort: high)

- Base: `21f43e8` Target: `1c84c04` (branch `feat/foundation`)
- Paths: `apps/api/src/{auth,lobby,realtime,http,infra,games}/**`, `apps/api/src/app.ts`, `apps/api/src/errors.ts`, `packages/shared/src/{auth,room,socket,errors}.ts`, `apps/api/test/**`.

### Acceptance criteria

- Registration, login, logout and sessions; username plus display name; protected endpoints; authenticated Socket.IO; configurable registration policy (open/invite/closed); input validation and rate limiting; secure production cookies and origin checks; server-derived identities.
- Public/private rooms, codes, join/leave, game selection, capacity, ownership, readiness, presence, reconnection, start authorization, lifecycle cleanup, typed Zod-validated events with acks and structured errors.
- Must prevent unauthorized actions, duplicate seats, concurrent over-capacity joins and reconnect-based seat takeover.

### Actual results (local)

- `bun run lint` pass; `bun run typecheck` pass (7 workspaces); `bun test` 62 pass / 0 fail.
- `bun run test:integration` (real Postgres 18 + Redis 8): 52 pass / 0 fail. Auth: 27 (cookie flags, prod `__Secure-`, policy modes, origin, rate limits, tampered/garbage cookies, logout/password-change revocation, socket handshake rejection, session sweep). Lobby: 25 (12-way concurrent join into 3 free seats, same-user cross-room race, ownership transfer, NOT_OWNER/NOT_IN_ROOM, seat takeover attempt, grace expiry, idle close, restart rehydration, missing ack, socket rate limit).
- GitHub Actions: CI green on `0b420c7` (checks + compose smoke).

### Review targets

1. Auth surface: Better Auth used only via `auth.api.*` from first-party routes (`auth/routes.ts`). Cookie forwarding, placeholder emails, invite comparison, login throttling (per-IP + per-username), account enumeration, error mapping.
2. Session revocation for sockets (`realtime/server.ts`): sign-out, password change, expiry sweep, per-event expiry check (`realtime/events.ts`). Can a revoked session keep acting?
3. `lobby/room-service.ts` concurrency: lock ordering, re-verification under lock, P2002 mapping in interactive transactions, `create` retry loop, `expireMember` / `closeRoom` guards, ownership transfer, IN_GAME leave semantics.
4. Presence correctness (`lobby/gateway.ts`): per-user queue, `isUserOnline` evaluated at execution, disconnect/reconnect races, restart behavior (`markAllDisconnected`), channel membership after join/leave/close.
5. Authorization gaps: any event or route where identity, seat or ownership could come from the client, or a non-member could observe room state (`room:state` broadcast channels).
6. Rate limiting and DoS: socket token bucket, Fastify limits with Redis, payload size limits, unbounded queries (`listPublic`, sweeper batches).
7. Test coverage gaps for the above.
