# Decisions

Short ADR-style records. Newest last. Change a decision only by adding a superseding entry.

## D1 — Modular monolith on Bun, single API instance (2026-12-05)

One Fastify + Socket.IO process owns HTTP, realtime and game runtimes. No Socket.IO Redis adapter. Correctness never depends on in-memory locks alone: Postgres row locks, unique constraints and optimistic versions guard every mutation, so an accidental second instance fails safely instead of corrupting state.

## D2 — TypeScript 6.0, not 7.0 (2026-12-05)

TS 7 (native compiler) is npm `latest`, but typescript-eslint and other tooling still declare `<6.1`. TS 6.0 is the stable JS-based compiler. Revisit in Phase 2.

## D3 — Biome instead of ESLint + Prettier (2026-12-05)

One fast tool for lint and format. `noRestrictedImports` blocks server-only packages in `apps/web`. A post-build script (`check:engine-leak`) also scans the web bundle for server-only marker strings.

## D4 — Prisma 7.10 with `@prisma/adapter-pg` (2026-12-05)

Prisma 8 is still an RC and outside better-auth's peer range (`^7`). The Prisma 7 `prisma-client` generator runs on Bun without native query engines. The client is generated into `packages/database/src/generated` (gitignored, generated on `bun install`).

## D5 — Socket.IO on Fastify's `node:http` server under Bun (2026-12-05)

Spike: polling, WebSocket-only, and polling→WebSocket upgrade all work on Bun 1.4.5, directly and through nginx (smoke test). `@socket.io/bun-engine` (0.1.x) was rejected as too immature.

## D6 — API runs from TypeScript source (2026-12-05)

Bun executes TS directly. The API image ships sources plus production dependencies. There is no bundle step, which avoids bundling Prisma's generated runtime. The web app is the only build artifact.

## D7 — Username-only accounts (2026-12-05)

Players register with username, display name and password. Better Auth requires an email, so the server stores `<uuid>@users.invalid`, which is never shown or used. No password recovery in Phase 1.

## D8 — Registration policy `open` by default (2026-12-05)

`REGISTRATION_MODE=open|invite|closed`. Operator choice for Phase 1. `invite` compares a shared code in constant time. Superseded by D16.

## D9 — Session storage (2026-12-05)

Sessions live in Postgres (source of truth, survive Redis loss). Redis is Better Auth secondary storage (session cache, auth rate limits) and the HTTP rate-limit store.

## D10 — Same-origin edge (2026-12-05)

nginx serves the SPA and proxies `/api` and `/socket.io` to the API. CORS is off. Only nginx is published, on `127.0.0.1:${HTTP_PORT}` for Cloudflare Tunnel. Local dev ports: Postgres 55432, Redis 56379 (avoids clashes with other local stacks).

## D11 — Sessions only in Postgres; supersedes D9 (2026-12-05)

Review checkpoint 2 showed that Better Auth's Redis secondary storage can keep accepting a session after its Postgres row is gone. Sessions now live only in Postgres: every HTTP check and every socket event (`SessionResolver.currentExpiry`, a primary-key lookup) sees revocation immediately. Redis is used only for rate limiting. Refreshed session cookies (sliding expiry) are forwarded on authenticated responses. Socket handshakes never refresh.

## D12 — Per-user serialization of membership and presence (2026-12-05)

`room:create|join|leave|sync`, connect/disconnect presence and sweeper expiry for one user run through a per-user `KeyedQueue`. Channel subscription uses join-then-verify, and presence is reconciled against live sockets after every membership change. The database remains the authority for seats; the queue only orders socket-side effects.

## D13 — Phase 2 seams for parallel game tracks (2026-12-06)

Six game tracks run in parallel worktrees, so shared files are edited once, by an integration agent, before the tracks start (P0). Tracks only add files they own.

- Game packages export `registration`, collected by `apps/api/src/games/production-games.ts` (catalog parity is tested).
- View and action contracts live in `@magdurlar/shared/games/*`.
- Boards and options are lazy chunks keyed by catalog id in `apps/web/src/games/{boards,options}.ts`.
- The lobby sends `gameConfig`.
- Server-only code is excluded three ways: Biome (web and shared), a Vite resolve/load guard on absolute paths under the server-only directories, and the bundle marker and manifest scan.
- Each worktree has its own compose project, ports, subnets, test databases and generated credentials (`docs/phase2/PLAN.md` §7).

No Phase 1 runtime behaviour changed. Rule variants for each game are recorded in `docs/games/<pkg>.md` and consolidated as D14 when the games merge.

## D14 — Phase 2 game variants (2026-12-06)

Six game packages (eight games) are merged on `feat/phase2-integration` (Pişti, Satranç, Türk Daması, Tavla, Okey + 101 Okey). The full numbered rule decisions, each with a test reference, live in `docs/games/<pkg>.md` under "Varyant kararları". The platform-level ones:

- **Pişti:** target score 101 by default (51 and 151 selectable); random first dealer, then rotation; an exact tie at the top extends the match.
- **Satranç:** draws by agreement (offer/respond, either player at any time) plus automatic draws with no claims (threefold repetition, fifty moves = 100 half-moves, insufficient material). The repetition key counts an en passant file only when a legal en passant capture exists (FIDE 9.2).
- **Türk Daması:** maximum capture counts men and kings equally, with free choice among maximal sequences. Captured pieces are removed immediately, there is no 180° king reversal, promotion happens at the end of the move, and kings fly. Automatic draws: one king each, or 100 quiet plies; players may also agree a draw (offer/respond).
- **Türk Daması, quiet-move variant (approved):** the 100-ply quiet counter resets **only on a capture or a forward man move**. A sideways man move counts as quiet. The task specification says "no capture and no man move", but sideways man moves can repeat forever and that would break the required guaranteed termination. Men never move backwards, so there are at most 88 forward moves per colour (176 in total) plus 31 captures, each followed by at most 100 quiet plies, so a game ends within 20 800 plies. Tests cover the reset rule, the 100-ply draw, win-over-draw precedence and 60-seed playouts at that cap.
- **Tavla:** no doubling cube; mars = 2 points with no triple game; maximum-dice rule enforced; resigning concedes the whole match.
- **İhaleli / Eşli Batak:** minimum bid 5 / 7, maximum 13; the last seat is forced to bid when everyone passes (no redeal); the bidder names trump and leads; must follow, beat and trump (under-trumping allowed when no trump can win); trump cannot be led until broken in the hand; failed contract scores −bid for the bidder and tricks for defenders; Eşli pools partners' tricks (failed: −bid to the bidder seat, 0 to the partner); random first dealer then rotation; 4/8/12 hands (default 8); ties share the win. Full list: `docs/games/batak.md`.
- **Pişti seats:** 2 or 4 only (catalog `seatCounts`); a three-seat room is rejected.
- **Okey / 101 Okey:** 12-13-1 allowed and 13-1-2 not; finish scoring −2 per other player with ×2 for an okey finish or seven pairs (stacking to ×4); stock exhaustion voids the hand; 101 rules are in `docs/games/okey.md`.

## D15 — Tavla turns are drafts until confirmed (2026-12-07)

The stored state keeps the committed turn start plus the list of provisional steps; the board fields hold the replayed result. `undo` and `reset` replay from the start, `confirm` commits. Each is an ordinary versioned action, so persistence, duplicate and stale checks, reconnect and restart need no new mechanism, and no migration. Rejected: a persisted snapshot stack (a second source of truth for at most four steps) and a client-side draft (the web cannot import the rules, and a refresh or second tab would lose it). Provisional moves are visible to the opponent: Tavla has no hidden information, and over the board you watch the checkers move. Rolling back to the previous release needs the confirm script in `docs/DEPLOYMENT.md`.

## D16 — Open registration, no invitation codes (2026-12-07); supersedes D8

`REGISTRATION_MODE=open|closed`, open by default; `closed` stays as an operator switch. Invitation codes are removed from the API, contract and UI. No database change: codes were never stored. A leftover `invite` value is read as `open` and logged at boot, because refusing to start would turn config drift into an outage and reading it as `closed` would silently block sign-ups. Per-IP registration limits, username uniqueness, password rules and sessions are unchanged. Private-room codes are unrelated and stay.

## D17 — One 300 s disconnect grace for waiting rooms and games (2026-12-07)

A seat survives 300 s without any authenticated socket of that user. After that a waiting member is removed, and a running game with such a player is aborted with no winner and its room closed. The deadline is computed from the persisted `disconnectedAt` with a 30 s floor after boot, so restarts neither extend abandoned rooms nor cut off players who are reconnecting. The cleanup worker re-checks under the room lock against live sockets. Single API instance assumed, as before. No schema change.

Accepted by the product owner: cleanup may lag the deadline by up to one sweep (about 5 s), and a successful reconnect in that window wins. There is deliberately no strict cutoff that would abort a game after its player is back.

## D18 — Unsent choices live in the browser (2026-12-07)

Move confirmation (Satranç, Dama), Batak bid/pass/trump selection and the Okey rack undo are local presentation state: nothing is sent until the confirm button, and the server still validates every action. Move and auction choices are dropped on a new version, session or connection change. The Okey arrangement survives other players' turns; its history holds only tile order and unsent groups (at most 20 entries) per session and hand, and is pruned as soon as a tile leaves, so nothing committed can be undone. Boards stay disabled until the projection includes the last accepted action and, after a reconnect, until the game has been re-read. "Confirm moves" is a device preference, off by default. All boards share one status component with one live region. No protocol or server change.

## D19 — Registration closed until the compliance release (2026-12-08); supersedes D16 for production

The default is `closed`, a leftover `invite` means closed, and production ignores `open` unless `COMPLIANCE_LAUNCH_APPROVED=true`. Development and test stacks follow `REGISTRATION_MODE` directly, so local use needs `REGISTRATION_MODE=open`. See `phase6/REGISTRATION-FREEZE.md`.
