# Security invariants

Every change must keep these true. Tests named in parentheses enforce them.

## Edge and infrastructure

- Only nginx is published, bound to `127.0.0.1`. Postgres and Redis sit on an `internal: true` network the edge network cannot reach (smoke).
- Test and development stacks never share resources with the main stack. A linked worktree must have its own `COMPOSE_PROJECT_NAME` (`compose-dev.sh`). e2e and smoke use fresh random projects and refuse existing projects, volumes, networks, containers, busy ports and overlapping subnets before creating anything (`lib/isolation.sh`). Worktree credentials are generated, never copied (`worktree-env.sh`).
- Containers run as non-root. nginx and api have read-only root filesystems with `tmpfs` scratch space (smoke).
- Secrets come only from environment variables. `.env` is gitignored, and `.env.example` holds placeholders. In production, the API refuses to start with a placeholder or short (<32 chars) `BETTER_AUTH_SECRET` (env tests).
- Test-only games cannot be enabled when `NODE_ENV=production` (env tests).
- nginx trusts `CF-Connecting-IP` only from `NGINX_REAL_IP_FROM` and overwrites `X-Real-IP` and `X-Forwarded-For`. The API trusts proxy headers only with `TRUST_PROXY=true`, which compose sets because the API is reachable solely via nginx.
- Strict CSP (`'self'` only, no inline scripts or styles), `X-Frame-Options: DENY`, nosniff, and self-hosted fonts.

## Authentication

- Session cookies are `HttpOnly` and `SameSite=Lax`, plus `Secure` in production. Better Auth CSRF and origin checks are on, with `trustedOrigins = [PUBLIC_ORIGIN]`.
- No Better Auth HTTP endpoints are exposed. First-party routes (`/api/register|login|logout|me`) call `auth.api.*`, enforce the registration policy and validate with strict Zod schemas.
- Non-auth state-changing HTTP routes require `Origin == PUBLIC_ORIGIN`.
- Socket.IO handshakes require `Origin == PUBLIC_ORIGIN` and a valid session. Sockets are disconnected on sign-out and when their session expires or is revoked.
- Sessions live only in Postgres, so revocation is immediate for HTTP and checked before every socket event (D11).
- Rate limits (Redis): a global HTTP limit, per-IP limits on register/login/password change, and per-username login attempts reserved atomically before verification. Sockets get a per-user in-memory token bucket.

## Account area (Phase 6C)

- Sensitive requests (password, username, export, deletion) carry the password; wrong guesses are limited per session (5 per 15 min) across all of them. Sign-in, password change and revocation are serialized per account. All require the session and `Origin == PUBLIC_ORIGIN`.
- No account route takes a user id. Session revocation matches id and owner in one statement and answers the same for foreign ids. Session listings never select the token.
- Every `/api/` response is `Cache-Control: no-store`. Request bodies are not logged.
- The export is a column allowlist validated against a strict schema; it never reads game state or events.
- Details: `docs/phase6/PRIVACY-CENTER.md`.

## Authorization and identity

- User identity comes only from the server session (`socket.data.userId` or the request session). Payload schemas are strict, so unknown keys such as `userId`, `ownerId` or `seat` are rejected.
- Owner-only: start game, change settings. Member-only: ready, leave, game actions. Game actions are bound to the caller's own seat.
- One seat per user across all rooms (DB unique `room_member.userId`). Seat uniqueness per room (DB unique `roomId, seat`). Capacity is checked under `SELECT … FOR UPDATE` on the room row.
- A reconnect re-binds sockets of the same user to their existing seat. No other user can claim a seat while it is held.
- A disconnected seat is held until a server-side deadline from the persisted `disconnectedAt`; no client event or countdown can shorten or extend it.
- `room:closure` answers only about a game the session's own user played in.

## Game state and hidden information

- The server is authoritative. Raw game state never leaves the API; clients get only `projectForPlayer(seat)` or `projectForSpectator()`.
- Transitions are serialized per game and persisted atomically (state + event) with a version check before broadcast. Duplicate `actionId`s and stale versions are rejected.
- Production randomness is `crypto.getRandomValues` with rejection sampling (unbiased). Seeded RNG exists for tests only, and the registry refuses it in production.
- `apps/web` and `packages/shared` cannot import the game engine, any game package or the database (Biome `noRestrictedImports`, checked against `games/*` by `production-games.test.ts`). The Vite `magdurlar:server-only-guard` plugin fails the build when any module resolves into `games/`, `packages/game-engine/` or `packages/database/` (guard tests). `bun run build` also scans the bundle for any `__MAGDURLAR_GAME_*__` marker and rejects server-only workspace dependencies in the web and shared manifests.
- Seats come only from `game_session.players` for the authenticated user. Actions must name the current `gameSessionId`, so a delayed action cannot land in a rematch. Duplicate ids are scoped per seat (memory and DB constraint).
- The actor's auth session is checked when the action enters the runtime queue, and again inside the commit transaction after the room lock (`FOR SHARE` on the session row orders the commit against sign-out).
- Private projections go only to the owner's `user:<id>` sockets, after a Postgres check of each socket's session held under `FOR SHARE` while emitting. Revoked or expired sockets are disconnected instead. `game:sync` requires current membership in the same query, and its reply is sent under the same `FOR SHARE` session check (a session revoked while the reply is built gets UNAUTHENTICATED and is disconnected).

## CP3 additions (Phase 2 final review)

- Hidden information per game: Pişti hands and stock; Okey/101 racks, stock and the indicator draw pool; Batak hands and the not-yet-named trump. Tavla, Dama and Satranç have no hidden state. Non-interference tests and frame-level e2e assertions cover Pişti, Okey, 101 and both Batak variants.
- The production registry contains no fixture game; `ENABLE_TEST_GAMES` with `NODE_ENV=production` is refused at startup. Smoke and e2e unset every shell variable that the generated env file controls, so an exported `NODE_ENV` or `ENABLE_TEST_GAMES` cannot change the stack under test.
- Worktree dev stacks always pass the validated project name to Compose with `-p`; the heavy-run lock reaps an unstamped lock only when the lock directory itself is at least 5 s old.
- Room capacity is validated against the game's allowed seat counts on create and update.
- Review records: `docs/reviews/cp3.md` (this review), `docs/reviews/*.md` (tracks), CP1 fixes in c6afe5f.

## Turn drafts (Phase 5A)

- Tavla `undo`/`reset` restore only the server-held turn start; clients never send board state. Both are versioned actions bound to one game session and are refused once the turn is confirmed.

## Web client

- Auth state lives only in httpOnly cookies; the client never stores tokens (no localStorage/sessionStorage) and renders user text only through React text nodes (no `dangerouslySetInnerHTML`).
- The post-login redirect (`?sonra=`) accepts only same-site relative paths (`/…`, not `//` or backslashes).
- Strict CSP from nginx (`default-src 'self'`, no inline scripts or styles); fonts are self-hosted.
- The client sends no identity, seat or owner fields; game actions carry only `gameSessionId`, `actionId`, `expectedVersion` and the action body.
- e2e verifies at the WebSocket-frame level that a player never receives another player's cards.
