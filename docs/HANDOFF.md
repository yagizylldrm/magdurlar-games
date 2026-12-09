# Handoff

**Phase 6G.2 pre-deployment cleanup (2026-12-09):** owner decisions recorded in `docs/phase6/DECISIONS.md` (D-6G2): D-1 wait for independent off-host deletion-journal durability before deploying (**restricted-deployment blocker, open**), D-2 privacy mailbox verified by the owner, D-3 legal documents remain unapproved drafts, D-4 infrastructure-specific details removed from the public documentation. The two operations documents were renamed `docs/phase6/PRODUCTION-INSTALL.md` and `PRODUCTION-DEPLOYMENT.md`. Documentation and fixture-name changes only; nothing deployed, merged or activated; Git history not rewritten.

**Phase 6G.1 release verification (2026-12-09):** final verification run and pull request; results in `docs/reviews/phase6g1.md`. Operator deployment procedure for the production host: `docs/phase6/PRODUCTION-DEPLOYMENT.md`; what the restricted release (registration closed, drafts only) can offer and the owner decisions that gate it: `docs/phase6/RESTRICTED-RELEASE.md`. No code change was needed. Nothing deployed, merged, tagged or activated.

**Phase 6F.2 compatibility patch (2026-12-09):** units and install procedure adapted to the production host's root-only Docker (`docs/phase6/PRODUCTION-INSTALL.md`, `infrastructure/ops-install/magdurlar-release`, `infrastructure/systemd/`). `restore.sh` now **requires** `--holds-register <file>` or `--no-holds-register`; the register is applied before any erasure. Backups are `root:<operator-group>` 2750/640 when `BACKUP_GROUP` is set; the lock and ops state live in `LOCK_DIR`/`STATE_DIR`. Kopia/R2 stays disabled; the off-host journal gap is open. Nothing was installed or run on the production host.

**Phase 6F.1 security closure (2026-12-09):** re-review of the 11 fixes done; fixes and declined items are listed in `docs/reviews/phase6f.md`. Behaviour changes to know: a restored account the journal lists as deleted keeps the API closed until `--acknowledge-held` records the decision in the journal (a hold row alone no longer reopens it); a committed erasure that cannot be journaled closes the API (`journal_write_failed`); no backup, snapshot or heartbeat while `RESTORE_PENDING`. Read BACKUP-RUNBOOK §5 (off-host durability, hold register, key-loss limits) before 6F.2.

**Phase 6F.1 (2026-12-09): infrastructure, security and operational readiness on `feat/phase6-privacy-compliance`; stopped at the checkpoint. Nothing pushed, merged, deployed or run on the production host.** Layered sign-in limits, session/socket races, redacted logs, deletion journal + signed ledger + restore gate (API 503 until reconciled), backup/verify/restore/rehearse scripts, `ops-status.sh`, example systemd units, runbooks. Rehearsals on isolated Docker stacks: restore (47 checks), Phase 5 upgrade and rollback, smoke. Read `docs/phase6/PRODUCTION-READINESS.md` first, then `OPERATOR-CHECKLIST.md` for 6F.2 on the production host and `docs/reviews/phase6f.md` for results and declined findings.

**Phase 6E (2026-12-09): Turkish/English localisation and bilingual How to Play on `feat/phase6-privacy-compliance`; stopped at the checkpoint. Nothing pushed, merged or deployed; registration still closed; legal texts still unapproved drafts.** Start at `docs/phase6/I18N.md`, then `TRANSLATION-GLOSSARY.md` and `GAME-INSTRUCTIONS.md`; results in `docs/reviews/phase6e.md`. The language lives in `mg.prefs.v1`; the browser shows text by error code, never a server message; tests pin Turkish via `apps/web/test/setup.ts`. Do not start 6F without approval.

**Phase 6D (2026-12-09): legal pages, policy versioning and registration declarations on `feat/phase6-privacy-compliance`; stopped at the checkpoint. Nothing pushed, merged or deployed; registration still closed; every legal text is an unapproved draft.** Start at `docs/phase6/LEGAL-PAGES.md`, then `POLICY-VERSIONING.md`, `LEGAL-CONFIGURATION.md` and the counsel package `LEGAL-REVIEW-PACK.md`; results in `docs/reviews/phase6d.md`. New setting `LEGAL_CONFIG_FILE` (operator details, not in the repository); new migration `20261209120000_legal_acceptance`. Do not start 6E without approval.

**Phase 6C (2026-12-08): Account and Privacy Center on `feat/phase6-privacy-compliance`; stopped at the checkpoint. Nothing pushed, merged or deployed.** Sessions, username and password change, JSON export, account deletion, public data-request page. Start at `docs/phase6/PRIVACY-CENTER.md`; results and review in `docs/reviews/phase6c.md`; 6D prerequisites at the end of `docs/phase6/DECISIONS.md`. Deletion needs `DELETION_LEDGER_KEY`. Do not start 6D without approval.

**Phase 6B (2026-12-08): data model, retention and lifecycle foundations on `feat/phase6-privacy-compliance`; stopped at the checkpoint. Nothing pushed, merged or deployed.** One migration; retention defaults to dry-run; account erasure and the export schema are internal only; production registration is closed without `COMPLIANCE_LAUNCH_APPROVED=true` (D19). Docs in `docs/phase6/` (start with `DECISIONS.md`), review in `docs/reviews/phase6b.md`. Next: human decisions, including whether to run `phase6/REGISTRATION-FREEZE.md` on the deployed Phase 5. Do not start 6C without approval. Local development now needs `REGISTRATION_MODE=open`.

**Phase 5E (2026-12-07): final release checkpoint on `feat/phase5-gameplay-ux`. Nothing pushed, merged, tagged or deployed.** Product code `6572c67`; results, rehearsal and open limitations in `docs/reviews/phase5e.md`; PR text in `docs/phase5/PR.md`; upgrade and rollback in DEPLOYMENT. Next: the human decision. Test containers are stopped, volumes kept.

**Phase 5B (2026-12-07): implemented and verified on `feat/phase5-gameplay-ux`; stopped at the checkpoint. Nothing pushed, merged or deployed.** Web only (D18, `docs/phase5/PLAN-5B.md`). Verified on `2ff5f99`: lint, typecheck, unit 591/0, integration 137/0, build + engine-leak, E2E 59/59, smoke. Codex High: six medium, fixed, not re-reviewed (`docs/reviews/phase5b.md`). 5A, 5C, 5D were approved by the user. Next: the human decision to push, merge and deploy.

**Phase 5C + 5D (2026-12-07): done and verified on `feat/phase5-gameplay-ux`; awaiting the human decision. Nothing pushed, merged or deployed.** Registration needs no invitation code (D16); a 300 s disconnect grace frees seats and aborts stranded games (D17). Verified on `76819c0` (its last edit was test-only; integration and typecheck were re-run after it, the rest just before): tracked-file lint, typecheck, unit 574/0, integration 137/0, build + engine-leak, E2E 55/55, smoke. Codex High: six medium, five fixed and one declined, no follow-up round (`docs/reviews/phase5cd.md`). Production env changes are documented in DEPLOYMENT, not applied: `REGISTRATION_MODE=open`, delete `REGISTRATION_INVITE_CODE`, `ROOM_RECONNECT_GRACE_SEC=300` or unset.

**Phase 5A (2026-12-07): checkpoint verified on `feat/phase5-gameplay-ux` (base `d13b1ad`). Nothing pushed, merged or deployed.** Tavla turns are drafts until "Turu bitir" (`docs/phase5/PLAN.md`, DECISIONS D15). Verified: tracked-file lint, typecheck, unit 570/0, integration 121/0, build + engine-leak, E2E 53/53, smoke. Codex High: five medium, fixed (`docs/reviews/phase5a.md`). 5B is an audit only (`docs/phase5/AUDIT-5B.md`). Next: 5C and 5D per `docs/phase5/PLAN-5CD.md`.

**Phase 4 final release checkpoint (2026-12-07): approved UI-6 closed out; awaiting the human decision to push/merge/deploy. Nothing is pushed, merged or deployed.** Final code revision `0a39a25` (later commits are docs only). Verified on it: typecheck clean, unit 545/0, integration 115/0, build + engine-leak (29 files), Chromium E2E 52/52 with retries off, smoke passed, `git diff --check` clean; tracked-file lint clean (whole-tree lint fails only on the user's untracked `packages/database` agent files). Final Codex High review (base `87114e6`): one high (rollback with an older API crashed the waiting table), fixed with a `teams?.` guard and rollback docs (web and API roll back together). Review-base record corrected in `docs/REVIEW.md`: the UI-6 review ran on `4fb77de` (= main), a superset covering Phase 2 + Phase 4; the true Phase 4 base is `87114e6`. The fixture lazy chunk was inspected and kept (inert, unreachable in production). Release summary, PR text, beta checklist, deploy/rollback: `docs/phase4/RELEASE.md`. The mg-uicards stack (cards track worktree `mg-ui-cards`) was already stopped; it was left as is. Limits: physical-device audio/vibration/keyboard untested; 559 kB index chunk; scoped label-in-name exception.

**Phase 4 UI-6 (2026-12-06): earlier checkpoint text (superseded by the entry above).**

**Phase 4 UI-5 (2026-12-06): checkpoint reached on `feat/phase4-ui-1b`, awaiting approval. Not merged to `main`, not pushed, not deployed.** Gameplay feel: presentation events derived only from clean +1 confirmed transitions (first snapshot, duplicates, gaps, other sessions and reconnect sync replies stay silent), CSS/WAAPI effects for all eight games, a synthesized Web Audio service (no assets), local preferences (Profil panel plus a header mute button), the phone 101 meld disclosure and an opening-threshold cue. Details, effects per game, decisions and the Codex round: `docs/reviews/ui5.md`; screenshots `docs/phase4/shots/ui5/`. Resume: wait for approval; UI-6 is not started. Limits: sound design and vibration are unverified by ear/hardware.

**Phase 4 UI-4 integration (2026-12-06): checkpoint reached on `feat/phase4-ui-1b`, awaiting approval. Not merged to `main`, not pushed, not deployed.** The three track branches are merged (`78f6a67` cards, `4a10732` boards, `784285a` tiles). Integration work on top: live seat presence through `PresenceProvider` (the redundant `PlayerStrip` is gone for games whose board shows every seat), one `GameResult` block (verdict, scores, readiness, rematch controls; penalty games rank lowest-first; one resignation wording, "teslim ol"), safe-area viewport and scrollable dialogs, a compact mobile Okey/101 table with the rack first and compact card opponents (count plus short stack on phones), a `short-land` (landscape phone) layout for Tavla, Satranç and Dama, and the Codex fixes (two-step card confirm, landscape boards). New specs: `e2e/okey101.e2e.ts` (real four-browser 101 hand driven by `e2e/okey101-bot.ts`, replayed in fresh rooms until an opening and a lay-off both happened) and `e2e/cards-touch.e2e.ts`. Details, results and limits: `docs/reviews/ui4int.md` and `docs/phase4/shots/ui4int/`. Resume: wait for approval, then UI-5 per `docs/phase4/PLAN.md` §9. Known limits: the 101 hand-finish by a player (not stock exhaustion) is not reached by the E2E bot (about 1% of hands); the /tasarim overflow fix was not re-verified in a dev server; the table is still about 1400 px tall at 360 px (rack, groups and melds stack; the rack sits above the melds).

**Phase 4 (UI/UX overhaul), 2026-12-06: UI-4P0 reached on `feat/phase4-ui-1b`.** UI-1a…UI-3 approved. UI-3 refinements, the room-contract metadata and the shared gameplay foundations are committed; the three UI-4 track worktrees are prepared and **not launched**. Resume from `docs/phase4/PLAN.md` §9, `docs/phase4/TRACKS.md` and `docs/phase4/ROOM-CONTRACT.md`; Phase 2 status follows below.

---

**Status (2026-12-06): CP3 done. Phase 2 complete on `feat/phase2-integration`; PR to `main` open, not merged, nothing deployed.** All eight games are available (Pişti, Satranç, Türk Daması, Tavla, Okey, 101 Okey, İhaleli Batak, Eşli Batak). Batak merged as 6e57a70 (`--no-ff`, worker commits preserved). Final Codex review (high, read-only): no critical findings; one high and five medium findings, all verified and fixed in 106a400 (details and tests: `docs/reviews/cp3.md`). No follow-up review was run.

**Verified on the final tree (INT isolation):** lint, typecheck (workspaces + e2e), `bun test` 468/0, integration 105/0, build plus engine-leak scan (26 files), e2e 13/13 (batak ×2, dama, okey, pisti, platform ×5, satranc, tavla ×2), smoke passed. Fresh `mg-int-e2e-*`/`mg-int-smoke-*` projects were used with the heavy-run lock; no containers, volumes, networks or images from them remain and the lock directory is empty. The main `magdurlar` project was not touched.

**Remaining:** human review and merge of the PR; deployment per `docs/DEPLOYMENT.md` (not executed). Known limitations: `docs/ARCHITECTURE.md` and DECISIONS D14.

---

Earlier status (CP2):

**Status (2026-12-06): CP2 integration done: tracks A–E merged on `feat/phase2-integration`; pre-Batak checkpoint.** Playable games: Pişti, Satranç, Türk Daması, Tavla, Okey, 101 Okey. Batak (İhaleli, Eşli) is not implemented; track F (`mg-batak`, `feat/game-batak`) is developed independently and is not merged. Nothing is merged into `main`, pushed or deployed.

**CP1 review (Codex High, targeted):** 4 high findings, all verified and fixed in c6afe5f: (1) stale-lock takeover race in the heavy-run lock, now serialized by a guard directory with a re-check; (2) the 20 GiB disk preflight would fail on CI runners, so `ci.yml` sets 8 GiB for the compose job; (3) Linux route parsing misread netstat, so Linux now uses `ip -4 route`; (4) `worktree-env.sh` create path omitted the internal-subnet keys and now calls `write_isolation`. No critical findings; cleanup, the production register limit and completed-game handling had none.

**CP2 verification on the merged tree:** lint, typecheck, build plus leak check (23 files), `bun test` 418/0, integration 99/0, e2e 11/11 (dama, okey, pisti, platform ×5, satranc, tavla ×2), smoke passed, and the e2e and smoke containers and images were cleaned up. Merge order A → B → D → C → E, all without conflicts; no track touched a shared file outside its ownership.

**Remaining before the final CP3:** implement track F (Batak) and merge it; run the PLAN §8 checklist; the final Codex review; PR to `main` (not merged). Open item: the §8 catalog check expects 8 games available, and Batak is still missing.

---

Earlier status (CP1):

**Status (2026-12-06): CP1 reached on `feat/phase2-integration`** (worktree `~/Coding_Stuff/mg-integration`). Phase 1 is on `main` (4fb77de); P0 seams are done; the reviewed A1 card foundation (51df4eb) is merged (e303d38); shared fixes for Docker recovery, networks, the finished-game board and e2e registration landed after it. `feat/game-batak` / `~/Coding_Stuff/mg-batak` is created from the CP1 head. **No game track is merged and none is marked complete.**

**Resume:** read `docs/phase2/PLAN.md` (§7 "Networks" and "Disk and heavy runs" are new), `docs/phase2/INTEGRATION.md`, `docs/TASKS.md` and this file. Each worker follows only `docs/phase2/tracks/<X>-<pkg>.md`.

**Worktrees:**

| Worktree         | Branch                    | Track state at CP1                                                   |
| ---------------- | ------------------------- | -------------------------------------------------------------------- |
| `mg-integration` | `feat/phase2-integration` | CP1                                                                  |
| `mg-pisti`       | `feat/game-pisti`         | d85bf1e; must merge integration and close review finding 2 (room)    |
| `mg-chess`       | `feat/game-chess`         | 02f2872; must merge integration and close the room.tsx request       |
| `mg-backgammon`  | `feat/game-backgammon`    | 0cf43d0; must merge integration and re-verify                        |
| `mg-draughts`    | `feat/game-draughts`      | 177f7d3; must merge integration, then run its e2e (never ran before) |
| `mg-okey`        | `feat/game-okey`          | 03de0db; must merge integration and re-verify                        |
| `mg-batak`       | `feat/game-batak`         | created at CP1; not started                                          |

**CP1 shared fixes (on top of e303d38):**

- `lobby.int.test.ts` derives catalog availability from `productionGames`; `buildApp`/`startTestServer` accept a `games` override, so "unavailable game" behaviour is tested with an empty registry.
- `room.tsx`: a finished game (completed or aborted) stays on the table read-only for its players until a rematch starts or they leave (`apps/web/src/lib/game-session.ts`: `tableMode`, `newerGame`, `canAct`, with unit tests). Integration test: final projection readable via `game:sync`, late action → `INVALID_STATE`, rematch → new session, old session id → `STALE_VERSION`, no old pushes after the rematch. e2e asserts `data-mode="finished"` with disabled controls.
- Networks: fixed /24s in 10.93.0.0/16 for every isolated network (`lib/subnets.ts`, `compose.isolated.yaml`, `compose.dev.isolated.yaml`); the preflight also rejects overlaps with host routes. `worktree:env <key> --refresh-network` rewrites only network keys.
- Disk: `e2e.sh`/`smoke.sh` take a cross-worktree lock, require 20 GiB free on host and Docker VM, and clean up with `down -v --rmi local`.
- e2e: `REGISTER_RATE_LIMIT_MAX` (default 5; production may not raise it) is 1000 on the throwaway e2e stack, because every browser shares the nginx gateway IP. Before this, the Okey spec plus the platform spec hit 429 on the sixth registration.

**Docker recovery (2026-12-06):** Docker Desktop healthy, VM disk writable. The abandoned `mg-tavla-e2e-b9f8051a` stack (5 exited containers, 2 volumes, 2 networks, 3 images ≈1.76 GB; working directory `mg-backgammon`) was removed by explicit name. Nothing else was removed; no prune. Cause of the earlier exhaustion: every e2e/smoke run built three new per-project images (`api` and `migrate` ≈0.84 GB each) that `down -v` left behind, plus BuildKit cache from six worktree build contexts, with runs in parallel. Its internal network also took 172.31.0.0/16 from Docker's default pool.

**Verified at CP1 (mg-integration, mg-int isolation, on 10.93.x subnets):**

- lint, typecheck, `bun test` (184/0 before the env test; env tests 11/0), `bun run test:integration` 77/0, build plus the leak check;
- `bun run smoke` passed, and its containers and images were removed;
- `bun run test:e2e` 5/5 (platform, including the finished-board assertion);
- trial merges (`git merge --no-commit`, then aborted) of each track onto the CP1 fixes: no conflicts. Lint, typecheck, unit and integration were green for all five (unit/int: Pişti 216/82, Satranç 253/81, Tavla 201/81, Dama 207/82, Okey 223/81). e2e (own spec plus platform): Dama 6/6, Satranç 6/6, Pişti 6/6, Tavla 7/7, Okey 6/6 (after the registration-limit fix).

**Dama decision 8 (accepted as a documented platform variant):** only captures and forward man moves reset the quiet counter. The termination bound holds: men never move backwards, so at most 88 forward moves per colour (176 in total) plus 31 captures, each followed by at most 100 quiet plies, gives ≤ 20 800 plies. Tests cover the reset rule, the 100-ply draw, win-over-draw precedence and 60-seed playouts at that cap. Record it in DECISIONS D14 at the Dama CP2 merge.

**Blockers:** none for CP1. Heavy Docker runs must stay serialized (the lock enforces it).
