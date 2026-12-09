# Phase 4 · UI-4 parallel tracks

Status: **UI-4 tracks done and integrated** (merges `78f6a67`, `4a10732`, `784285a`; integration work and review in `docs/reviews/ui4int.md`). The text below is the original brief.

## 1. Worktrees and isolation

| Track                                | Env key    | Compose project | Postgres / Redis / HTTP | e2e / smoke port | Subnets (10.93.0.0/16)                     |
| ------------------------------------ | ---------- | --------------- | ----------------------- | ---------------- | ------------------------------------------ |
| Integration (this checkout, `mg-ui`) | `ui`       | `mg-ui`         | 55447 / 56387 / 8097    | 18197 / 18297    | 10.93.112.0/24 (dev), 10.93.116.0/24 (e2e) |
| A · Card                             | `uicards`  | `mg-uicards`    | 55448 / 56388 / 8098    | 18198 / 18298    | 10.93.128.0/24 (dev), 10.93.132.0/24 (e2e) |
| B · Board                            | `uiboards` | `mg-uiboards`   | 55449 / 56389 / 8099    | 18199 / 18299    | 10.93.144.0/24 (dev), 10.93.148.0/24 (e2e) |
| C · Tile                             | `uitiles`  | `mg-uitiles`    | 55450 / 56390 / 8100    | 18200 / 18300    | 10.93.160.0/24 (dev), 10.93.164.0/24 (e2e) |

- Every worktree has its own `.env` and `.env.isolation` from `bun run worktree:env <key>` (fresh random credentials, never copied), its own test database `magdurlar_<key>_test` and compose project. Subnets come from `infrastructure/scripts/lib/subnets.ts` (tracks 7–10), never Docker's default pools.
- Heavy work (Docker builds, `bun run test:e2e`, `bun run smoke`) takes the shared lock automatically (`heavy_lock_acquire` in `infrastructure/scripts/lib/isolation.sh`, `~/.cache/magdurlar/docker-heavy.lock`). Run them one at a time and never bypass the lock. Never `docker system prune`, never touch another project, production, the production host, Cloudflare or DNS.
- Worktrees: `~/Coding_Stuff/mg-ui-cards` (`feat/phase4-ui-cards`), `~/Coding_Stuff/mg-ui-boards` (`feat/phase4-ui-boards`), `~/Coding_Stuff/mg-ui-tiles` (`feat/phase4-ui-tiles`), all created from the UI-4P0 head.

## 2. File ownership (no overlap)

| Area                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Owner           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| `apps/web/src/games/{pisti,batak,cards}/**`, `apps/web/test/games/{pisti,batak,cards}/**` (new), `e2e/{pisti,batak}.e2e.ts`                                                                                                                                                                                                                                                                                                                                              | **A · Card**    |
| `apps/web/src/games/{satranc,dama,tavla}/**`, `apps/web/test/games/{satranc,dama,tavla}/**`, `e2e/{satranc,dama,tavla}.e2e.ts`                                                                                                                                                                                                                                                                                                                                           | **B · Board**   |
| `apps/web/src/games/okey/**`, `apps/web/test/games/okey/**`, `e2e/okey.e2e.ts`                                                                                                                                                                                                                                                                                                                                                                                           | **C · Tile**    |
| Everything else, in particular `apps/web/src/components/**` (incl. `game/*`, `ui/*`, `art/*`, `room/*`), `apps/web/src/games/{common,boards.ts,options.ts}`, `apps/web/src/pages/**`, `apps/web/src/styles.css`, `apps/web/src/lib/**`, `packages/**`, `apps/api/**`, `games/**` (engines), `e2e/helpers.ts`, `e2e/{platform,lobby,restart}.e2e.ts`, `infrastructure/**`, `compose*.yaml`, `package.json`, `bun.lock`, `biome.json`, `docs/**` except the track's report | **Integration** |

Rules for every worker:

- Game-specific assets (SVG pieces, board art, tile faces) live inside the track's own game folder. Do not edit `components/art/game-art.tsx`; the catalog illustrations are Integration's.
- Need a shared change (a new variant of `PlayerSeat`, a token, a util class)? Do **not** edit it. Write the request in `docs/phase4/requests/<track>.md` (new file, yours alone) and work around it locally; Integration merges it.
- No new dependencies, no manifest or lockfile edits. `apps/web` never imports `@magdurlar/game-engine` or `games/*`; shared types come from `@magdurlar/shared`.
- Never touch engines or rules. No changes to the server projection, room contract or socket events.
- Keep every test id and accessible name that an e2e spec reads (`turn-indicator`, `seat` attributes, `game-table`, `game-result`, `room-code`, `score-total`, board-specific ids). If one must change, document it in your report.
- Semantic tokens only (no raw hex or Tailwind palette colours in UI; game artwork is the exception and stays independent of theme tokens). Roboto Slab, Midnight palette. Turkish UI text, English code and comments.
- Boards stay reduced-motion safe (the global `prefers-reduced-motion` rule applies; do not add JS animation that ignores it) and keyboard operable; legal, selected, disabled and focus states use the shared `play-target` utility (`data-legal`, `data-selected`, `disabled`/`aria-disabled`).
- Pass before reporting: `bun test` (unit), `bun run typecheck`, `bunx biome check <owned paths>`, `bun run build` (includes the engine-leak check), and your own e2e specs via `bun run test:e2e e2e/<spec>` (takes the lock). Conventional Commits, small commits on your branch, no force-push, no merge to `main`.
- Report: final SHA, exact test results, screenshots (desktop 1440×900 and mobile 390×844, board in play and finished) under `docs/phase4/shots/<track>/`, and any shared-file requests.

## 3. What every board must adopt (UI-4 foundations, already on the base)

- `GameHeader`, `GameStage` (board-first layout; board gets the main column), `PlayerSeat`/`PlayerStrip` (turn, connection and team indicators; keep the `data-testid="seat"` attributes), `ScorePanel` + `ProgressMeter` (secondary info behind an accessible disclosure), `GameResult` (ranking and rematch gate) from `apps/web/src/components/game/`.
- The room shell currently renders a `PlayerStrip` beside the board. Where a board draws its own seats with the same information (name, online state, turn, team), the board keeps the `data-testid="seat"` attributes on those elements and tells Integration in its report so the strip can be dropped for that game. Do not remove information or functionality.
- Team display comes from `room.teams` (public metadata, see `docs/phase4/ROOM-CONTRACT.md`); a board gets it through the `PlayerStrip`/room, never by inferring from seat parity. Seat order for turns is `room.turnOrder`.
- Sizes derive from `--play-card-w`, `--play-tile-w`, `--play-square` so one hand/board fits 360 px wide phones without horizontal scroll.

## 4. Track specs

### Track A · Card (Pişti, İhaleli Batak, Eşli Batak)

Implement the Phase 4 gameplay redesign for the card boards: the table seen from above with the viewer's hand at the bottom, opponents' hands as backs with counts, the trick/pile area centred, last-trick or last-hand recap on demand, score tables inside `ScorePanel`, bidding/trump controls as a bottom panel that never covers the hand, partner/team display for Eşli Batak and partnered Pişti from `room.teams`. Fan layout that stays legible with 13 cards on a 360 px phone (overlap, then horizontal scroll as the last resort), tap-to-select then confirm for small screens, legal cards marked with `data-legal`. Specs to keep green: `e2e/pisti.e2e.ts`, `e2e/batak.e2e.ts`. Own: `games/pisti`, `games/batak`, `games/cards`.

### Track B · Board (Satranç, Türk Daması, Tavla)

Boards sized from `--play-square` and the container so the whole board is visible without scrolling on a phone; file/rank labels, last-move highlight, legal-destination markers (`data-legal`), selected-piece state, captured pieces and move list in `ScorePanel`, orientation so the viewer's pieces are at the bottom, promotion and multi-capture flows touch friendly (min 44 px targets, or larger hit areas than the drawn square). Tavla: point numbering, bar, bearing off, dice and remaining pips, doubling if the engine offers it. Specs to keep green: `e2e/satranc.e2e.ts`, `e2e/dama.e2e.ts`, `e2e/tavla.e2e.ts`. Own: `games/satranc`, `games/dama`, `games/tavla`.

### Track C · Tile (Okey, 101 Okey)

Rack with drag-free tap-to-select/tap-to-place arrangement (keyboard operable), groups visually separated, indicator tile and okey joker clear, discard pile per seat in the real turn order (`room.turnOrder`), draw from stock/discard affordance, 101 meld area and score table in `ScorePanel` (pairs teams from `room.teams`), end-of-hand reveal that shows only what the server projection allows. Tiles size from `--play-tile-w`; a 14/15-tile rack fits 360 px wide (two rows allowed). Specs to keep green: `e2e/okey.e2e.ts`. Own: `games/okey`.

## 5. Launching (not done in UI-4P0)

From each worktree, after `bun install --frozen-lockfile` and `bun run worktree:env <key>` (both already done by UI-4P0 prep), start the worker with a prompt that contains only: the base SHA, "read docs/phase4/TRACKS.md §1–§4 and your track spec", and the report format above. See the final UI-4P0 report for the exact commands.
