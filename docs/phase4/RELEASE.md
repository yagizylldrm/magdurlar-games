# Phase 4 release summary and checklists

Branch `feat/phase4-ui-1b` (UI-1a…UI-6). **Not merged, not pushed, not deployed.** Release candidate code revision: see the final SHA in `docs/HANDOFF.md`. Phase 4 adds **no database migrations and no engine, scoring or game-rule changes**. It has one small, additive API change: the room snapshot gains `teams` and `turnOrder` (seat numbers only; `apps/api/src/lobby/room-service.ts`, `game-service.ts`, `launcher.ts`, `packages/shared/src/room.ts`). Everything else is web, tests and docs.

## Summary

A complete UI/UX overhaul of Mağdurlar Games: design system, landing, catalog, lobby, waiting rooms, profile, and all eight game tables (Pişti, Satranç, Türk Daması, Tavla, Okey, 101 Okey, İhaleli Batak, Eşli Batak) with phone layouts, live presence, one result/rematch block, synthesized sound and motion with local preferences. UI-6 added the axe accessibility gate, a responsive sweep, cross-browser runs and a release review. Details per phase: `docs/reviews/ui*.md`; UI-6 in `docs/reviews/ui6.md`.

## Verification on the release revision

| Check                                                                                                               | Result                          |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Lint (repo, 230 files)                                                                                              | clean                           |
| Typecheck (workspaces, `tsc -p e2e`)                                                                                | clean                           |
| Unit (`bun test`)                                                                                                   | 545 pass, 0 fail                |
| Integration (Postgres + Redis)                                                                                      | 115 pass, 0 fail                |
| Production build + engine-leak                                                                                      | built; 29 files scanned, passed |
| E2E, Chromium (full suite, includes the axe gate and responsive sweep)                                              | 52 / 52, `retries: 0`           |
| E2E, Firefox + WebKit (platform, lobby, Pişti, Satranç, Okey, feedback and audio init, phone card confirm, 390×520) | 44 / 44 (22 per browser)        |
| Docker smoke (production-configured stack)                                                                          | passed                          |
| `git diff --check`                                                                                                  | clean                           |

Flakiness observed while stabilising (all fixed in tests or product): Pişti first-play capture (about 20% of deals); responsive Okey/101 probe at 360×740 (first tile under the sticky header: real, fixed with `scroll-padding`); the per-IP request budget refusing a sign-up under suite load; leaked browser contexts starving WebKit; a Firefox-then-WebKit lobby row collision. The final runs needed **0 retries**.

## Known limitations

- Index chunk 559.30 kB (172.86 kB gzip); react-dom, react-router and zod are 70% of it. Not optimised: no low-risk change with meaningful gain.
- The inert fixture table is a separate 2.8 kB lazy chunk in `dist`; production never loads it.
- `label-content-name-mismatch` is excluded for card, chess-square and tray-counter glyphs only (graphic duplicates of a full accessible name).
- Narrow Tavla points, Okey tiles and overlapping card hands are below the 24 px/44 px ideal in places; every action has an equivalent larger control or keyboard path (see `ui6.md`).
- Physical iPhone/Android, audio output, vibration and the on-screen keyboard are untested. Playwright WebKit is not a phone.
- Lab performance only (Lighthouse/CPU throttling); no real-user data.
- Not in scope: touch drag-and-drop, background music, bots, matchmaking, rankings.

## Manual beta checklist (physical devices, 2–4 people)

Use at least one iPhone (Safari) and one Android phone (Chrome), plus a desktop browser. For every game:

- [ ] Sign up/in, create a room (public and private), join by code, see presence dots and the "Sıra sende" cue.
- [ ] Sound plays after the first tap, mute works, vibration (if enabled) fires once per event and not on reload, reduced-motion setting removes motion.
- [ ] Rotate the phone mid-game; nothing overflows, the primary control stays reachable.
- [ ] Open the keyboard (rename in profile, join-by-code dialog): dialog stays scrollable and the submit button reachable.
- [ ] Refresh mid-game, background the tab for a minute, switch Wi-Fi/mobile data: the table converges, no sound or effect replay.
- [ ] Resign/leave confirmation wording, finished block (winner/draw, scores), ready and rematch.

Per game:

- [ ] **Pişti:** select then confirm a card on a phone, capture and Pişti effects, scores per deal.
- [ ] **Satranç:** select a piece and legal target in portrait and landscape; promotion dialog (Escape, focus); check/mate/draw wording.
- [ ] **Türk Daması:** forced captures, multi-jump, king promotion.
- [ ] **Tavla:** tap points (narrow ones too) or use the move list; bar, bear-off, doubles.
- [ ] **Okey:** draw, select tile, discard, show; joker display.
- [ ] **101 Okey:** rack, groups, opening threshold cue, meld disclosure on phone, lay-off to melds, scores lowest-wins, negative scores.
- [ ] **İhaleli Batak:** bidding, trump choice, no individual ranking beyond the rules.
- [ ] **Eşli Batak:** team identification without colour alone, team totals only.
- [ ] Long Turkish names (Ç Ğ İ Ö Ş Ü) in lobby, seat plates and results.

## Deployment checklist (Nitro Docker Compose + Cloudflare Tunnel)

Not executed. See also `docs/DEPLOYMENT.md`.

Before:

- [ ] Human review and approved merge of `feat/phase4-ui-1b` into `main`; CI green.
- [ ] Production `.env` unchanged in structure from Phase 2 (no new variables); `ENABLE_TEST_GAMES=false`; `REGISTER_RATE_LIMIT_MAX` unset.
- [ ] Note the currently running image tags (`docker compose images`) and take a Postgres backup (`pg_dump`) even though Phase 4 has no migration.

Deploy:

- [ ] `git pull` the release commit; `docker compose up -d --build`; the API image changes too (room snapshot fields), so deploy web and API together; the migrate step applies nothing new.
- [ ] `docker compose ps`: all healthy, migrate exited 0 and applied nothing new.

Verify (through the tunnel):

- [ ] `/healthz`, `/api/health/ready`; `/api/games` lists eight games and no `fixture`.
- [ ] `/tasarim` and `/fixture` routes give the 404 page; no source maps are served.
- [ ] Two accounts, one hand, each browser sees only its own cards; API restart keeps seats.

Rollback:

- [ ] Phase 4 changes no data, so rollback is a rebuild of the previous release commit. Roll back **web and API together** (`git checkout <previous release commit>` and `docker compose up -d --build`, or retag both saved images). Open Phase 4 tabs may meet a pre-Phase-4 room snapshot without `teams` on reconnect: the client tolerates that (no team labels) and a reload fetches the old UI. Do not run the Phase 4 web with a rolled-back API for longer than that.
- [ ] Restore the Postgres backup only if data corruption is suspected (not expected).
- [ ] After rollback repeat the "Verify" list.
