# Phase 4 · UI Overhaul Plan

Status (2026-12-06): **UI-1a, UI-1b committed; UI-2 and UI-3 implemented, stopping at the UI-3 visual checkpoint. Nothing merged to `main`, nothing deployed.** Input: `docs/phase4/AUDIT.md` (baseline of 87114e6).

## 0. Approved decisions

| Date       | Decision                                                                                                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-06 | **Typography:** Roboto Slab Variable (`@fontsource-variable/roboto-slab` 5.3.0) replaces Inter and Fraunces, for headings, body, navigation and controls. Tabular numerals for scores. No second family, no monospace. |
| 2026-12-06 | **Palette "Midnight":** background `#10151E`, surface `#1C2431`, table `#27394D`, accent `#90B7D7`, foreground `#E8EEF5`, muted `#A3B1C4`. Supersedes obsidian / forest green / brass / ivory.                         |
| 2026-12-06 | **Scope for now:** typography and semantic colour tokens only. No layout, logo, navigation or board redesign; no gradients or decorative effects (grain, vignette) until separately approved.                          |
| 2026-12-06 | Success, warning and error keep their own hues (not the accent). Card suits, piece colours and tile colours are game artwork and keep their pre-Midnight values and contrast.                                          |

Further approved on 2026-12-06: text hierarchy (fg / secondary / muted / subtle), status colours, weights (logo 800–900, h1 700, h2–h4 600, controls 500, body 400), tabular numerals for scores, counters and room codes, and the UI-1b…UI-6 sequence in §2 with its constraints: frontend only; no unsupported features (rankings, bots, chat, friends, online counts, clocks, seat switching, kicking); game artwork independent of theme tokens; no colour-only status.

## 1. Direction: "Mağdurlar Kulübü"

A private card-room with an arcade in the back room. Dark, tactile, quiet. The _table_ is the hero; the interface is furniture.

### 1.1 Colour: Midnight (implemented in UI-1a, `apps/web/src/styles.css`)

Components use **semantic Tailwind tokens only**; no raw hex outside `styles.css`. Enforced by `apps/web/test/tokens.test.ts` (in `bun test`).

| Token (`--color-*`) | Value     | Role                                                                        |
| ------------------- | --------- | --------------------------------------------------------------------------- |
| `canvas`            | `#10151e` | Page background, inset wells (inputs, seat rows)                            |
| `surface`           | `#1c2431` | Panels, raised areas                                                        |
| `table`             | `#27394d` | Play surfaces and interactive fills                                         |
| `accent`            | `#90b7d7` | The only accent: primary action, focus, active turn, selection; also "info" |
| `fg`                | `#e8eef5` | Text: primary                                                               |
| `secondary`         | `#c3cedc` | Text: secondary (body copy, supporting values)                              |
| `muted`             | `#a3b1c4` | Text: labels, captions                                                      |
| `subtle`            | `#8394aa` | Text: placeholders, tertiary meta. Canvas and surface only (not on `table`) |

Derived solid colours (no gradients): `line` `#35455c` (hairline), `edge` `#64778f` (control boundary, ≥ 3:1 on canvas and surface), `table-hover` `#31465e`, `accent-hover` `#a9c8e2`, `accent-dim` `#6e96b9`.

Status: `success` `#73c69b`, `warning` `#e5bc64`, `danger` `#ed818d`. One value each, used for text and (with alpha) fills; each is ≥ 4.5:1 on canvas, surface and table. Warning (≈ 42°) and danger (≈ 353°) are ≈ 49° apart, and every status is also carried by an icon and wording, never colour alone (the UI-1b primitives enforce this).

Game artwork is independent of the theme: `paper` `#f7f0e1`, `paper-dim` `#d2c5a6`, `paper-edge` `#a89c80`, `ink` `#0d1612`, `ink-soft` `#22362d`, `tile-wild` `#c28e35`, `check` `#c9533f` (chess check square). Card suits (`red-700`) and Okey tile hues are unchanged.

Type weights (§1.2): logo 800–900, h1 700, h2–h4 600, controls 500, body 400.

### 1.2 Typography: Roboto Slab Variable (implemented in UI-1a)

- One family for everything; `--font-sans` = Roboto Slab Variable, then `ui-serif, Georgia, serif`. Headings are weight 600 via a base rule (`h1–h4`), with `text-wrap: balance`.
- Numerals: Tailwind `tabular-nums` on scores (Pişti, Batak, Okey, Tavla, Dama counter, chess move list, Okey seat counts). The former `font-mono` uses (dice, off-board counters, chess move list) now use tabular Roboto Slab.
- **Assets:** the package ships seven subsets; only `latin` (34 KB) and `latin-ext` (21 KB) are declared, with the package's own unicode ranges, so the build emits exactly two woff2 files (55 KB). The package's `wght.css` is not imported.
- **Turkish:** ç ö ü and ı (U+0131) are in `latin`; ğ Ğ ş Ş İ (U+011E–011F, U+015E–015F, U+0130) are in `latin-ext`. Verified in a real browser: a canvas width comparison against two different fallback fonts reported no missing glyph for ğĞşŞİıçÇöÖüÜ, both faces reported `loaded`, and the landing page requested exactly those two woff2 files.
- **Licence:** Apache-2.0 per the package's `LICENSE` and `metadata.json` ("Copyright 2018 The Roboto Slab Project Authors"); the licence text ships at `/licenses/roboto-slab-apache-2.0.txt`. Not independently confirmed against upstream beyond what the package states.
- Self-hosted, no CDN. Roboto Slab is wider than Inter: on 390 px screens the seat rows' "çevrim içi" now wraps to two lines (Batak, long usernames); no page gained horizontal scroll (all 25 mobile captures are 390 px wide).

### 1.3 Structure and components

- Replace the universal `Panel` with three surfaces: **Table** (the `table` colour, flat), **Sheet** (flat `surface` areas separated by hairlines and space), **Plain**. Boxes only where elevation conveys hierarchy.
- No pill badges. Status is plain text plus a small square marker or accent hairline; "Hazır" becomes a ticked seat edge, not a chip.
- Buttons: at most one filled accent primary per view; secondary = text with underline/hairline; pressed state (`translateY(1px)`); 44 px minimum on touch.
- Icons: per-category lucide icons give way to **custom SVG game marks** (§1.4). Lucide stays for utility glyphs only (copy, leave, logout) at one stroke width.
- Layout: left-aligned editorial grid, asymmetric lobby (room list as a ledger, create/join as a side sheet); slim header with wordmark; mobile bottom tab bar for Lobi / Oyunlar / Profil (frees the ~100 px second header row).
- Room: **table-first**. Board takes the full content width; seats sit at/around the table where the game allows and in a slim strip otherwise; room code and leave live in a header strip; the "Oyun sürüyor" panel goes (G10).
- Copy: fix G5/G12 strings; no exclamation marks; Turkish sentence case; no "Oops".

### 1.4 Identity and artwork

- **Wordmark** "Mağdurlar" in Roboto Slab, and a **monogram** shared by header and favicon (fixes G6).
- **Eight game marks**, one SVG each on shared geometry and stroke: okey tile, 101 stacked tiles, tavla point + checker, dama disc on grid, satranç knight, pişti paired cards, batak spade, eşli batak two spades.
- **Tactile boards** in inline SVG/CSS (no raster, no new libs): flat `table` surfaces; chess/dama boards with rails and rank/file labels; tavla with a framed board, clear triangle contrast and real dice; okey tiles with bevel and a legible joker mark; card faces with a restrained custom suit set and J/Q/K treatment; one custom card back.
- No gradients, grain or other decorative effects unless separately approved.
- Motion: 120–220 ms, transform/opacity only, one easing curve; deal / place / turn emphasis. **All of it off under `prefers-reduced-motion`** (the existing global override stays).

## 2. Milestones and approval gates

Each is a feature branch off `feat/phase4-ui`, small Conventional Commits, no force-push, no direct merge to `main`. After each visual milestone: desktop and mobile screenshots, before/after, test results, commit SHA, open problems; **stop for visual approval**. Representative screenshots are committed under `docs/phase4/shots/<milestone>/`; full sets stay local.

| #     | Milestone                                                                                                                                                                                                                                              | Status                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| UI-1a | Typography and semantic colour tokens, text hierarchy, status colours, mobile seat metadata                                                                                                                                                            | **done, approved, committed**                         |
| UI-1b | **Brand and design system:** SVG mark, wordmark, favicon; eight game illustrations; redesigned primitives (button, input, select, checkbox/radio, dialog, bottom sheet, nav, avatar, status, tooltip, empty/loading/error, toast); local-only showcase | **done, approved** (diamond-pip refinement committed) |
| UI-2  | Landing (editorial, artwork-led; headline "Masaya otur, el dağıtılsın."), compact varied game catalog, sign-in/registration (autocomplete, validation, invite code kept), 404, discreet footer with GitHub link                                        | **done** (`a839736`), approved with UI-3 pending      |
| UI-3  | Navigation (compact desktop bar; mobile bottom nav Lobi/Oyunlar/Profil with safe-area, hidden in play), room-first lobby (create and join in dialog/bottom sheet, category filters, room rows), virtual-table waiting room                             | **done, awaiting visual approval**                    |
| UI-4  | **Game tables** (highest priority): shared gameplay shell, then three parallel families: Pişti+Batak, Satranç+Dama+Tavla, Okey+101                                                                                                                     | after UI-3 approval                                   |
| UI-5  | Animation (confirmed state only, reduced-motion aware) and optional sound (mute persisted, no autoplay, licences documented)                                                                                                                           | after UI-4 approval                                   |
| UI-6  | Mobile/a11y/performance sweep at 320/390/430/768/1280/1440 incl. landscape; axe; bundle before/after; final full verification (unit, integration, E2E, smoke, eight games, no fixture)                                                                 | last                                                  |

Parallel worktrees are used only for the three UI-4 board families, after the shared shell (design system, navigation, lobby, room shell) is merged. Integration alone owns shared files, `package.json`, `bun.lock` and global config. Each worktree gets a unique compose project, credentials, ports and subnets (`worktree-env.sh` may be extended for them); heavy builds and E2E use the shared lock and disk preflight; never prune, never touch unrelated projects or production.

## 3. File ownership

Only `apps/web`, `docs/phase4`, `e2e/visual` and (for documented selector fixes) `e2e/*.e2e.ts` change. One owner per file per milestone.

| Area                                       | Files                                                                                                                                                                                          | Owner                    |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Tokens, fonts, primitives, brand, showcase | `styles.css`, `components/ui/*`, `components/brand/*`, `components/art/*`, `pages/design.tsx` (dev only), `index.html`, `public/*`, `package.json`, `bun.lock`                                 | UI-1b (then integration) |
| Landing, auth, catalog, footer             | `pages/{landing,auth,not-found,games}.tsx`, `components/game-card.tsx`, footer part of `components/layout.tsx`                                                                                 | UI-2                     |
| Navigation, lobby, room shell              | `components/layout.tsx` (nav), `pages/{lobby,room,profile}.tsx`, `games/common/*`, `components/fixture-table.tsx`                                                                              | UI-3                     |
| Cards family                               | `games/cards/*`, `games/pisti/*`, `games/batak/*`                                                                                                                                              | UI-4a                    |
| Boards family                              | `games/satranc/*`, `games/dama/*`, `games/tavla/*`                                                                                                                                             | UI-4b                    |
| Okey family                                | `games/okey/*`                                                                                                                                                                                 | UI-4c                    |
| **Forbidden**                              | `packages/*`, top-level `games/*` engines, `apps/api/*`, `compose*.yaml`, `docs/SECURITY.md`, `.env*`, pre-existing untracked `packages/database/{.agents,.claude,.windsurf,skills-lock.json}` | nobody                   |

`apps/web/src/lib/*` is read-only unless a bug is found (separate reviewed commit). If a desired improvement needs a backend change it is documented and approval requested, never implemented here.

## 4. Visual acceptance criteria

Checked at 1440×900, 768×1024, 390×844 and 320×640 against harness screenshots.

**Global**

1. Body text ≥ 4.5:1; large text, control boundaries, focus rings and state indicators ≥ 3:1 (a script computes this from tokens).
2. One accent (`#90B7D7`). No purple/blue gradient, no `#000`/`#fff`, no pill chips, no panel inside a panel.
3. At least four distinct type levels per page; headings sentence case; numerals tabular.
4. Touch targets ≥ 44×44 px (hit area may exceed the visible shape, e.g. chess squares, tavla points).
5. No horizontal scroll at 320 px; no clipped text at 200 % zoom.
6. Designed empty, loading and error states for lobby, room, profile and the games list.
7. Under `prefers-reduced-motion: reduce` nothing animates.

**Pages**

- _Landing:_ first screen = wordmark, one headline, one primary action, a hint of the games, asymmetric composition. No 4-up identical card row; no repeated "Oynanabilir".
- _Lobby:_ rooms scan as a ledger (game mark, name, seats x/y, join) with a designed empty state; join-by-code and create share one sheet.
- _Room:_ board uses ≥ 90 % of the content width on desktop; no "Oyun sürüyor" panel; the active seat is identifiable by a non-colour cue plus an accent edge.
- _Auth / 404:_ branded, asymmetric, no 400 px void.

**Games** (each state captured on desktop and mobile)

- _Pişti:_ table fills the board area; whose turn it is is the most prominent text; announcements stay in the existing live region.
- _Batak:_ the hand is never dimmed just because it isn't your turn (illegal cards get a distinct non-opacity treatment with ≥ 3:1 boundary); four seats read as a table; names wrap to at most 2 lines at 390 px.
- _Okey/101:_ each player appears once; "SAHTE" replaced by a padded joker mark; sort controls have text labels and accessible names; tiles ≥ 44 px wide on touch.
- _Satranç:_ board ≥ 560 px on desktop (≈ full width on mobile); rank/file labels outside squares; white and black pieces separable in grayscale; last move, selection and check visible.
- _Dama:_ each disc colour vs each square colour ≥ 3:1; king mark visible; labelled files/ranks.
- _Tavla:_ triangle colours ≥ 3:1 apart; dice drawn; borne-off labelled "Toplanan x/15"; point hit areas ≥ 44 px on mobile.
- _Cards:_ custom faces and back; rank and suit legible at hand size; suits distinguished by symbol, not colour alone.

## 5. Testing strategy

Existing gates stay green at every milestone; nothing is reported as passing without running it.

1. `bun run lint`, `typecheck`, `bun test`, `bun run build` (includes the engine-leak scan: `apps/web` must not import `@magdurlar/game-engine` or `games/*`).
2. `bun run test:e2e`: the 13 existing specs are the **behavioural regression contract** (multiplayer, private projections, reconnect, registration). No spec is edited to make a redesign pass; if a selector must change, the change is wrong, not the spec.
3. `test:integration` and `smoke` at UI-3 and UI-6 only (UI doesn't touch the API; this checks the built artefacts).

New, informational first:

4. **Visual harness** (`e2e/visual/`, derived from `docs/phase4/audit-shots/capture.ts.txt`): drives the real UI through scripted states for each game and captures four viewports. UI-1 stores today's look in `docs/phase4/baseline/`. Run only against an isolated stack (own project name, `10.93.x` subnets, free port, torn down by explicit name; heavy-run lock for e2e).
5. **Token contrast test** (`apps/web/test/tokens.test.ts`, runs in `bun test`, no dependency): fails below the §4 ratios. _Done in UI-1a._
6. **Accessibility pass** per milestone: keyboard-only walkthrough, accessible-name check against §6, reduced-motion run, 200 % zoom, 320 px. Automated axe would need `@axe-core/playwright` (§8).
7. **Unit tests** only where logic appears (orientation helpers, layout calculators).
8. **Bundle budget:** record gzip size in UI-1; each milestone reports the delta; entry chunk grows ≤ 40 KB gzip; board chunks stay lazy.
9. **Codex review** at UI-1, UI-3, UI-5, UI-6 through `docs/REVIEW.md` (security invariants, a11y, no engine imports, test-id contract). Verify each finding before fixing; at most two follow-up rounds.

## 6. Contracts that must not move

- **Test ids** in `apps/web/src` (full list from `grep -rhoE 'data-testid=…'`): `*-board`, `my-hand`, `hand-card`, `rack`, `rack-tile`, `seat` (with `data-user`, `data-ready`), `seat-{n}`, `room-code`, `turn-indicator`, `game-table`, `game-result`, `score-*`, `tavla-*`, `dama-*`, `chess-*`, `square`, `bid-*`, `trump-*`, `promote-*`, and the others. Renaming or removing one is a breaking change.
- **Accessible names used by e2e** (exact Turkish): buttons "Hazırım", "Oyunu başlat", "Masayı kur", "Masaya otur", "Hesap oluştur", "Giriş yap", "Çıkış", "Kaydet", "Teklif et", "Pas geç", "Reddet", "Beraberlik teklif et", "Koz: Maça", "5 ihale ver", "7 ihale ver"; labels "Kullanıcı adı", "Şifre", "Görünen ad", "Oda kodu", "Masa adı", "Oyun", "Özel", "Oyuncu sayısı", "El sayısı", "Bitiş puanı", "Başlangıç puanı", "Maç kaç puan?"; region "Oyun bitti"; heading "Masa ayarları"; link "Profil"; text "Oyunu oda sahibi başlatır.", "Görünen ad güncellendi.". Visible text may be added; these names may not change. (The lobby notice string in G5 is not asserted by e2e.)
- `#ana-icerik` (skip target) and `#oyun-masasi` (e2e start signal).
- Identity from the server session only; projections only; nothing from the engine in the client bundle; Zod validation in `lib/api.ts` and `lib/socket.tsx` untouched.

## 7. Risks

| Risk                                                                                | Mitigation                                                                             |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Board redesign breaks an interaction the audit didn't capture (opening states only) | UI-1 harness captures mid-game states first; e2e is the contract; one board per commit |
| Font lacks Turkish glyphs or bloats payload                                         | Glyph-proof gate; two woff2 files only (55 KB); verified                               |
| Mobile tab bar changes navigation semantics                                         | Same `NavLink` routes, no new routes; keyboard order checked                           |
| Heavy SVG art hurts performance                                                     | Static inline SVG, no filters on animated elements, bundle budget                      |
| Harness leaks into shared Docker state                                              | Own project name, `10.93.x` subnets, port check, explicit-name teardown                |

## 8. Open decisions

None blocking UI-1b. Settled: typography, palette, hierarchy tokens, parallel worktrees for the UI-4 families (§2), `@axe-core/playwright` allowed as a dev dependency (UI-6), bottom navigation on mobile (UI-3).

E2E selector change log (behavioural assertion preserved):

- `e2e/helpers.ts`, `e2e/platform.e2e.ts`: room creation and join-by-code moved into dialogs (UI-3), so the tests first click `Masa kur` / `Kodla katıl`. Labels, buttons and assertions inside the dialogs are unchanged.
- New `e2e/lobby.e2e.ts` (5 tests): dialog focus and Escape, category filter with long names and the return-to-room link, mobile bottom navigation hidden during play, two- and four-player team waiting tables, invite-mode registration.

Known limitations (UI-3): the room snapshot does not carry game options, so partner pairing is shown only for Eşli Batak (always played in teams); Pişti-with-partners and 101 Okey pairs need `gameConfig` in `RoomSnapshot` (backend change, not made). Seat order is drawn clockwise from the viewer; the engine turn direction is not exposed. The GitHub footer link points at the repository's `origin` URL.

- `e2e/dama.e2e.ts`: `toHaveClass(/bg-danger-500\/20/)` → `toHaveClass(/bg-danger\/20/)`. The asserted behaviour (captured squares carry the capture highlight, alongside `data-captured="true"`) is unchanged; only the Tailwind token name changed with the colour tokens.

## 9. Out of scope (would need backend work)

Avatars or uploads, rankings or win statistics, friends lists, chat or emotes, spectator counts or lists, rule explainers beyond catalog text, server-driven sounds, per-user themes, languages other than Turkish. If the design later wants one, it becomes a separate API proposal outside Phase 4.

## 9. UI-3 refinements and UI-4P0 (2026-12-06)

- **UI-3 refinements (`4892d34`):** waiting-room tables are game-family previews (framed card oval, 8×8 board for Satranç/Dama, backgammon board, tile table with racks); they are decoration only, seats, readiness, host and empty seats are unchanged and sit outside the table so long names cannot overlap it. Lobby: wrapped category filters, illustrated empty state with the primary action "Masa aç", seat-dot occupancy next to the numbers, `title` on truncated room and owner names. The select chevron was missing because an arbitrary `bg-[url(…)]` value cannot contain spaces; it is now the `select-chevron` utility in `styles.css`.
- **Room contract (`6e50ac8`):** `RoomSnapshot.teams` and `turnOrder` (see `ROOM-CONTRACT.md`); the only backend change. The web no longer derives teams from seat parity.
- **Gameplay foundations (`14c962b`):** `apps/web/src/components/game/*` (GameHeader, PlayerSeat/PlayerStrip, ScorePanel, ProgressMeter, GameResult, GameStage), `lib/game-ui.ts`, `play-target` states and sizing variables. Boards are untouched. The strip stays under the board until a track's board draws equivalent seats itself (then Integration drops it for that game).
- **E2E changes:** `lobby.e2e.ts` gained assertions (title on truncated names, occupancy text, bottom nav never covers the last room on a 360 px-high phone) and one test (select chevron drawn; Pişti partner labels come from the room metadata: alone → planned teams, two players → none, three → 0 & 2 vs 1 & 3). No selector of an existing test changed.
- **Tracks:** `TRACKS.md` holds worktrees, ownership and the three specs. Not launched.
