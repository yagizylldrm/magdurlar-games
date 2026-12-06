# CP3 final integration review

Codex (gpt-6.2-sol, high, read-only), scope `4fb77de..6e57a70`, brief in `docs/REVIEW.md` ("Phase 2 CP3"). Per-track reviews: `docs/reviews/*.md`; CP1 review fixed in c6afe5f.

No critical findings and no hidden-card or server-bundle leaks. All six findings were verified against the code and fixed in 106a400:

1. **High:** an exported empty `COMPOSE_PROJECT_NAME` made `compose-dev.sh` pass its worktree check but target the main `magdurlar` project. Now `-p "$project"` is passed explicitly and the variable is unset.
2. **Medium:** a waiter could reap a lock another job had just taken (unstamped window, wait time used as lock age). Reaping an unstamped lock now requires the lock directory to be at least 5 s old. Test added.
3. **Medium:** exported `NODE_ENV`/`ENABLE_TEST_GAMES` and credential variables overrode the generated smoke/e2e env file. All keys of that file are now in `COMPOSE_ISOLATION_UNSET`. Test added.
4. **Medium:** `io.disconnectSockets(true)` on shutdown sent a server disconnect that the browser never retries. Removed; `io.close()` drops the transport so tabs reconnect. Regression test: `e2e/restart.e2e.ts` restarts the API container with two open tabs (no reload) and checks reconnection, seats, hand, version and a further move; it fails with the old `disconnectSockets` call and passes without it.
5. **Medium:** one failed `game:state` delivery left a player on a stale turn. Delivery now retries 3 times with backoff.
6. **Medium:** the lobby offered a three-seat Pişti room that could not start. Catalog `seatCounts: [2, 4]`, enforced on create and update (API) and in both capacity selectors. Tests added.

## Follow-up review (fixes in 106a400 only)

Codex High, one round. No critical findings; two high findings, both confirmed and fixed:

1. `compose-dev.sh` forwarded caller arguments after `-p`, so a second `-p magdurlar` could still select the main stack, and an inherited `COMPOSE_PROJECT_NAME` could point at another worktree. The wrapper now takes the name from the worktree's `.env` only, refuses a differing environment value and refuses `-p`/`--project-name`.
2. On Linux, `stat -f %m` prints filesystem text and succeeds, so the lock-age check broke and an unstamped lock could make every run spin. Age now uses GNU `stat -c %Y` first, requires a numeric value, and a failed reap falls through to the sleep and timeout. Tests added.
