# Pull request

**Title:** feat: Phase 4 UI/UX overhaul (design system, eight game tables, phone layouts, presence, feedback, accessibility gate)

## Summary

- New design system, landing, catalog, lobby, waiting rooms, profile and all eight game tables (Pişti, Satranç, Türk Daması, Tavla, Okey, 101 Okey, İhaleli Batak, Eşli Batak), with phone portrait/landscape layouts.
- Live seat presence, one shared result/readiness/rematch block, teams never ranked individually, 101 scores lowest-wins.
- Gameplay feel: effects and a synthesized Web Audio service driven only by confirmed +1 transitions (sync replies, reloads and first snapshots stay silent); local preferences; reduced-motion support.
- Quality gate: axe WCAG 2.2 AA on 14 real states, a 6-viewport × 8-game responsive sweep, Chromium/Firefox/WebKit runs, security and production-surface audit, two Codex release reviews.

## Contract and deployment notes

- **No database migrations, no engine or game-rule changes.**
- One additive API change: the room snapshot gains `teams` and `turnOrder` (seat numbers only). Deploy and roll back web and API together. The web client tolerates a snapshot without `teams`.
- `apps/web` imports no engine or `games/*` code (engine-leak check passes); production lists eight games and no fixture; `/tasarim` and harness routes are absent.

## Verification (final code revision 0a39a25)

Typecheck clean; unit 545/0; integration 115/0; production build + engine-leak passed; Chromium E2E 52/52 (retries off); Firefox + WebKit subset 44/44; Docker smoke passed; `git diff --check` clean.

## Known limitations

Physical iPhone/Android, audio, vibration and the on-screen keyboard are untested (manual beta, checklist in `docs/phase4/RELEASE.md`). Index chunk 559 kB (173 kB gzip). Scoped axe exception for glyph graphics on cards, chess squares and Tavla tray. Lab performance only.

## Test plan

- [ ] Manual beta checklist (all eight games, iPhone Safari + Android Chrome + desktop)
- [ ] Deployment and rollback checklist in `docs/DEPLOYMENT.md` and `docs/phase4/RELEASE.md`
