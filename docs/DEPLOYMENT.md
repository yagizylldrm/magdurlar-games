# Production deployment checklist (production host + Cloudflare Tunnel)

**Not executed.** Nothing here has been run against the production host, any cloud VM, DNS or Cloudflare.

## Before deploying

- [ ] The Phase 5 pull request reviewed and merged to `main` by a human; CI green.
- [ ] Production `.env` (never committed): `NODE_ENV=production`, `ENABLE_TEST_GAMES=false`, `PUBLIC_ORIGIN=https://<public host>`, strong unique `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `BETTER_AUTH_SECRET` (`openssl rand -hex 32`), `REGISTRATION_MODE` chosen deliberately, `HTTP_PORT` for the loopback listener.
- [ ] The `REGISTER_RATE_LIMIT_MAX` override stays unset (the API refuses to raise it in production).
- [ ] Back up the database (Phase 5 upgrade step 1).

## Deploy (on the host)

- [ ] `git pull` the release commit; `docker compose up -d --build` (main project `magdurlar`, no worktree overrides).
- [ ] `docker compose ps`: postgres, redis, migrate (exited 0), api and nginx healthy.
- [ ] nginx listens only on `127.0.0.1:${HTTP_PORT}`; postgres and redis publish no ports.

## Phase 6B (not released)

Upgrade, rollback and restore: `phase6/MIGRATION-RECOVERY.md`. Closing registration on the deployed Phase 5: `phase6/REGISTRATION-FREEZE.md`. Production registration stays closed without `COMPLIANCE_LAUNCH_APPROVED=true`.

## Phase 5: upgrade and rollback

Previous release: `d13b1ad` (Phase 4). No database migration. Rehearsed locally on a production-mode stack (`reviews/phase5e.md`); never run against production.

- **Web and API are deployed and rolled back together.**
- **Open browser tabs must reload.** A tab loaded before the release has no "Turu bitir" button, and its registration form still sends an invitation code, which the new API refuses.

### Upgrade

1. Back up the database and keep a copy of the current `.env` (rollback needs it):
   `docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup-phase4.sql` and `cp .env .env.phase4`.
2. Edit `.env`: set `REGISTRATION_MODE=open`, delete `REGISTRATION_INVITE_CODE`, set `ROOM_RECONNECT_GRACE_SEC=300` (a copy of the old example says 60, which would stay in force). Registration is then public, limited to 5 sign-ups per client IP per 10 minutes. (An unedited `.env` still starts: `invite` is treated as open, with a warning in the API log.)
3. Check out the release commit and run `docker compose up -d --build`.
4. Expect a short interruption. If only the API container is recreated, nginx can answer 502 for about 10 to 15 s until it resolves the new address.
5. Ask players to reload.

What happens to existing data: accounts, sessions, room codes, links and saved games carry over unchanged. A Tavla turn that was half played keeps its board and dice; the steps already played stay final. Rooms whose players have been absent longer than the grace close about 30 s after the new API starts.

### Rollback

Order matters: step 2 uses the **Phase 5 image**, so run it before checking out or building the old revision.

1. `docker compose stop api`
2. `docker compose run --rm --no-deps api bun apps/api/src/games/tavla-confirm-pending.ts` (prints how many turns it confirmed; safe to run twice).
3. Restore the saved `.env` (`cp .env.phase4 .env`). Keeping the Phase 5 file also starts, but Phase 4 would then stay open to public registration.
4. Check out `d13b1ad` and run `docker compose up -d --build`. Phase 4 gives every seated player a fresh reconnect grace at start.
5. Ask players to reload.

How step 2 treats unconfirmed Tavla turns:

| Saved turn                                           | Result                                                                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Every required step played, "Turu bitir" not pressed | **Committed**, as if confirmed: the turn passes; a winning turn ends the game or match                                   |
| Some steps played, more required                     | **Played steps are kept and become final**; the remaining dice are played under the old rules; undo history is discarded |
| No step played, or any other game                    | Untouched                                                                                                                |

Without step 2 a completed, unconfirmed turn can only be resigned under the old rules. Accounts created on Phase 5 keep working on Phase 4.

Players will also notice that Batak bids, passes and trump choices, and Dama draw offers, need a confirmation.

## Cloudflare Tunnel

- [ ] The tunnel ingress points at `http://127.0.0.1:${HTTP_PORT}`; the public hostname matches `PUBLIC_ORIGIN`.
- [ ] WebSockets are enabled for the hostname (Socket.IO).
- [ ] `NGINX_REAL_IP_FROM` trusts only the tunnel/gateway hop so client IPs and rate limits are real.

## After deploying

- [ ] `GET /healthz` (nginx, returns `ok`) and `GET /api/health/ready` (API, checks Postgres and Redis) return OK through the tunnel. `/api/health/live` is the liveness probe.
- [ ] `GET /api/games` lists exactly eight available games and no `fixture` (the smoke test asserts this on the production-configured stack).
- [ ] Register two accounts, play one hand of one game, check each browser sees only its own cards.
- [ ] Restart the api container once while a room is open: players keep their seats and the open tab reconnects.
- [ ] Rollback plan: the "Phase 5: upgrade and rollback" section above, plus the database backup for data issues.
