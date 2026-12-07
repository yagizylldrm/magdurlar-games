# Production deployment checklist (Nitro + Cloudflare Tunnel)

**Not executed.** Nothing here has been run against Nitro, Oracle, DNS or Cloudflare.

## Before deploying

- [ ] The Phase 4 release (`feat/phase4-ui-1b`, which contains Phase 2) reviewed and merged to `main` by a human; CI green. Phase 4 adds no migrations but does add two fields to the room snapshot (`teams`, `turnOrder`), so web and API are deployed and rolled back together; see `docs/phase4/RELEASE.md` for the release summary, beta checklist and rollback steps.
- [ ] Production `.env` (never committed): `NODE_ENV=production`, `ENABLE_TEST_GAMES=false`, `PUBLIC_ORIGIN=https://<public host>`, strong unique `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `BETTER_AUTH_SECRET` (`openssl rand -hex 32`), `REGISTRATION_MODE` chosen deliberately, `HTTP_PORT` for the loopback listener.
- [ ] The `REGISTER_RATE_LIMIT_MAX` override stays unset (the API refuses to raise it in production).
- [ ] Back up the Postgres volume before the first migration run.

## Deploy (on the host)

- [ ] `git pull` the release commit; `docker compose up -d --build` (main project `magdurlar`, no worktree overrides).
- [ ] `docker compose ps`: postgres, redis, migrate (exited 0), api and nginx healthy.
- [ ] nginx listens only on `127.0.0.1:${HTTP_PORT}`; postgres and redis publish no ports.

## Phase 5 release notes

- No database migration. Deploy web and API together, and ask players to reload open tabs: a tab loaded before the release has no "Turu bitir" button.
- **Rolling back past Phase 5A** (in this order): stop the new API (`docker compose stop api`); confirm completed but unconfirmed Tavla turns with the new image (`docker compose run --rm --no-deps api bun apps/api/src/games/tavla-confirm-pending.ts`); then start the previous API and web together. Without this step such a game can only be resigned under the old rules.

- **Environment change (before deploying Phase 5C):** set `REGISTRATION_MODE=open` and delete `REGISTRATION_INVITE_CODE` in the production `.env`. Both the previous and the new API start with these, so rollback needs no further change. Registration is then public; the per-IP limit stays at 5 per 10 minutes.

- **Environment change (Phase 5D):** set `ROOM_RECONNECT_GRACE_SEC=300` or remove it. A `.env` copied from the earlier example says 60, which would stay in force. No migration. Rooms whose players are already absent longer than the grace close about 30 s after the new API starts.

- **Phase 5B:** web only. No migration or environment change. Players will notice that Batak bids, passes and trump choices, and Dama draw offers, now need a confirmation.

## Cloudflare Tunnel

- [ ] The tunnel ingress points at `http://127.0.0.1:${HTTP_PORT}`; the public hostname matches `PUBLIC_ORIGIN`.
- [ ] WebSockets are enabled for the hostname (Socket.IO).
- [ ] `NGINX_REAL_IP_FROM` trusts only the tunnel/gateway hop so client IPs and rate limits are real.

## After deploying

- [ ] `GET /healthz` (nginx, returns `ok`) and `GET /api/health/ready` (API, checks Postgres and Redis) return OK through the tunnel. `/api/health/live` is the liveness probe.
- [ ] `GET /api/games` lists exactly eight available games and no `fixture` (the smoke test asserts this on the production-configured stack).
- [ ] Register two accounts, play one hand of one game, check each browser sees only its own cards.
- [ ] Restart the api container once while a room is open: players keep their seats and the open tab reconnects.
- [ ] Rollback plan: the previous release commit/image tag (Phase 4 changes no data; roll back web and API together, because the Phase 4 API adds `teams`/`turnOrder` to the room snapshot and the Phase 4 web tolerates, but is not designed for, an older API), plus the database backup for data issues.
