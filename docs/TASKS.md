# Phase 1 tasks

## M1 — Repository and infrastructure

- [x] Workspaces, TS 6 strict presets, Biome, root scripts, bun.lock
- [x] Prisma schema + initial migration (auth, lobby, game tables)
- [x] API skeleton: env validation, health, logging, graceful shutdown, Socket.IO attach
- [x] Web skeleton (Vite, React, Tailwind, self-hosted fonts)
- [x] Dockerfiles (api, web/nginx), compose prod + dev override (hot reload verified)
- [x] Smoke script (health, proxy, WS upgrade, isolation, non-root, SIGTERM)
- [x] CI workflow, engine-leak check
- [x] Codex review #1 (7 findings: 2 high, 4 medium, 1 low; all fixed)

## M2 — Authentication

- [x] Better Auth (username plugin, Prisma adapter, Redis secondary storage, cookies, origins)
- [x] /api/register|login|logout|me|me/password (policy, validation, rate limits)
- [x] Socket auth + revocation; integration tests (27)

## M3 — Lobby

- [x] RoomService (create/join/leave/ready/settings/start) with locking
- [x] Presence, reconnect grace, sweeper; typed socket handlers
- [x] Concurrency and authorization tests (25)
- [x] Codex review #2 (9 findings: 2 high, 6 medium, 1 low → fixed; follow-up round: 1 high (test safety), 3 medium, 1 low → fixed)

## M4 — Game engine

- [x] Engine types, runtime, RNG, helpers, registry, fixture game
- [x] API GameService (persistence, projections, sync, restart rehydration)
- [x] Integrity, isolation, RNG tests (engine 32, fixture 12, API games 8)
- [x] Codex review #3 (+2 follow-up rounds, all findings fixed)

## M5 — Frontend

- [x] Landing, auth, games dashboard, lobby, room, profile (Turkish, responsive, accessible)
- [x] Typed socket layer (acks, reconnect resync), session-ended handling, Turkish error mapping
- [x] Test-only fixture table (each player sees only their own hand); route-level code splitting

## M6 — Integration

- [x] Full suite, builds, compose smoke, Playwright two-browser flows (CI runs e2e after smoke)
- [x] Codex review #4 (+2 follow-up rounds, all findings fixed); final report
- [x] Release gate: targeted Codex review of the unreviewed checkpoint 3/4 fixes (3 high + 1 docs finding, all fixed); PR to `main`

# Phase 2 tasks (plan: `docs/phase2/PLAN.md`)

## P0 — Integration seams (`feat/phase2-integration`)

- [x] Game package scaffolds, registry seam, catalog parity test
- [x] `@magdurlar/shared/games/*` export; Biome restrictions for web and shared; marker regex and manifest leak check
- [x] Vite server-only guard with positive and negative tests
- [x] Docker/compose wiring for the game packages; `bun.lock`
- [x] Web board and options registries, room and lobby integration, `TurnIndicator`
- [x] API `game-flow` helpers and e2e helpers (identity- and version-aware projection checks)
- [x] Isolation tooling (`worktree:env`, compose wrapper, smoke/e2e preflight)
- [x] Plan, six track specs and the integration guide in `docs/phase2/`
- [x] Full regression suite (unit, integration, build and leak check, e2e, smoke)

## Tracks (each: implementation → verification → one Codex review → report)

- [x] A Pişti (merged at CP2)
- [x] B Satranç (merged at CP2)
- [x] C Tavla (merged at CP2)
- [x] D Türk Daması (merged at CP2)
- [x] E Okey + 101 Okey (merged at CP2)
- [x] F İhaleli + Eşli Batak (merged at CP3, 6e57a70)

## Integration

- [x] CP1 merge A1 (e303d38); create `feat/game-batak` worktree
- [x] CP1 shared fixes: registry-derived availability test, read-only finished board, fixed 10.93/16 subnets with route checks, disk preflight, heavy-run lock, `--rmi local`, e2e registration limit
- [x] Tracks verified through trial merges on the CP1 head (including Dama e2e)
- [x] CP2 merge A → B → D → C → E; full suite, e2e 11/11, smoke green; CP1 Codex review fixed (c6afe5f)
- [x] F merge (6e57a70); all eight games available
- [x] CP3 full suite, final Codex review (6 findings fixed in 106a400, `docs/reviews/cp3.md`), D14 record, README/ARCHITECTURE/SECURITY/DEPLOYMENT docs
- [ ] PR to `main` open; human review and merge; deployment (see `docs/DEPLOYMENT.md`)

## Phase 4 UI/UX overhaul

- [x] UI-0 audit, UI-1a tokens, UI-1b brand and design system, UI-2 public pages, UI-3 navigation/lobby/waiting rooms (all approved)
- [x] UI-3 refinements: table previews per game family, lobby filters/empty state/occupancy, select chevron
- [x] Room contract: public `teams` and `turnOrder` (integration-tested)
- [x] UI-4 shared gameplay foundations (header, seats, score panel, result, stage, play states)
- [x] Three track worktrees prepared (A cards, B boards, C tiles); specs in `docs/phase4/TRACKS.md`
- [ ] Launch tracks A, B, C (not started); each: implementation → verification → report
- [ ] Integration: merge tracks, drop `PlayerStrip` where boards draw their own seats, full suite, Codex review at the milestone, human review

## Phase 4 — UI-4 integration

- [x] Merge tracks A (cards), B (boards), C (tiles) with separate merge commits
- [x] Seat presence context, drop redundant player strip, unified result/rematch block, one resignation wording
- [x] Safe-area viewport, scrollable dialogs, mobile Okey/101 and card-table compaction, landscape layout for Tavla/Satranç/Dama
- [x] Real 101 Okey E2E and phone card-confirm E2E
- [x] Verification (unit, integration, typecheck, build + leak, e2e 22/22, smoke) and one Codex High review (2 high, fixed)
- [x] Approval of UI-4 (conditional, 4142c4d)

## Phase 4 — UI-5 gameplay feel

- [x] Motion tokens, prefs (sound, volume, turn sound, motion, vibration), synthesized audio, confirmed-transition events
- [x] Effects for cards, boards and tiles; phone 101 meld disclosure; 101 opening cue
- [x] Profile panel and in-game mute control
- [x] Unit tests, E2E (feedback, 390×520 gameplay), Codex High review (4 findings fixed)
- [x] Approval of UI-5 (123fa8e)

## Phase 4 — UI-6 release gate

- [x] Axe accessibility gate (14 real states, WCAG 2.2 AA) and fixes (dialog focus restore in WebKit, scroll-padding, promotion dialog)
- [x] Responsive sweep (6 viewports × 8 games), Firefox/WebKit runs, lab performance, security and production-surface audit
- [x] Codex High release review (5 medium) and one follow-up (1 high), all fixed
- [x] Final verification, release docs (`docs/reviews/ui6.md`, `docs/phase4/RELEASE.md`)
- [x] Approval of UI-6
- [x] Final verification on the final revision, fixture chunk inspection, review-base correction, final Codex High review (1 high, fixed)
- [ ] Human decision: push, PR, merge, deploy (not done)

## Phase 5 — gameplay UX

- [x] 5A Tavla transactional turns: engine, API tests, web, E2E, docs, Codex review
- [x] 5B interaction audit
- [x] 5B implementation: shared status, Batak confirm, chess/Dama move confirmation, Okey undo, Pişti feedback; Codex review
- [x] 5C open registration without invitation codes
- [x] 5D five-minute disconnect grace and abandoned-room cleanup
- [x] 5E release verification: Codex review, upgrade/rollback rehearsal, cross-browser subset, PR description
- [ ] Human decision: push, PR, merge, deploy

## Phase 6 — privacy and compliance

- [x] 6A audit and plan
- [x] 6B schema, retention (dry-run), erasure foundations, registration gate, migration and recovery rehearsal, Codex review
- [ ] Human: freeze registration on production; owner and counsel questions; push, merge, deploy
- [x] 6C Account and Privacy Center (`docs/reviews/phase6c.md`)
- [x] 6D legal pages (drafts), policy registry and versioning, operator configuration, registration declarations, terms transition, account-wide reauthentication limit (`docs/reviews/phase6d.md`)
- [ ] Human (6D): counsel review of the six drafts (`docs/phase6/LEGAL-REVIEW-PACK.md`); operator identity and address; transfer safeguards; approve versions; launch approval; verify closed registration on production
- [x] 6E Turkish/English localisation, all eight games, bilingual How to Play, tests, docs (`docs/reviews/phase6e.md`)
- [ ] 6F remaining 6D findings and launch blockers; human: push, merge, deploy

## Phase 6F.1 — infrastructure, security, operations

- [x] Layered sign-in limits, reauth session cap
- [x] Session/socket race tests, deleted-account sockets
- [x] Log redaction (API, nginx), bounded rotation for ordinary services
- [x] Deletion journal, signed ledger v3, restore gate, holds-first restore
- [x] Backup, verify, restore, rehearse scripts; ops-status; systemd examples (not installed)
- [x] Restore and upgrade rehearsals on isolated stacks; Codex High review, findings fixed
- [x] Security closure: Codex High re-review of the 11 fixes, confirmed findings fixed with regression tests (`docs/reviews/phase6f.md`), runbooks cover off-host journal durability, recovery point, hold register, restore gate, key-loss limits
- [x] 6F.2 compatibility patch: root-owned versioned install (`PRODUCTION-INSTALL.md`), units for a root-only Docker host, group-readable backup output, hold register applied before erasure, off-host gap documented
- [ ] **Blocker (D-1): independent off-host deletion-journal durability; deployment waits for it** (`docs/phase6/RESTRICTED-RELEASE.md`)
- [x] 6G.2: pre-deployment documentation cleanup (owner decisions D-1 to D-4, host-specific details removed)
- [x] 6G.1: final release verification, `PRODUCTION-DEPLOYMENT.md` and `RESTRICTED-RELEASE.md`, pull request (not merged)
- [ ] 6F.2: run `OPERATOR-CHECKLIST.md` on the production host, install timers, first real backup and off-host copy, answer L-8, L-22–L-26
