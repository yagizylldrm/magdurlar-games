# Mağdurlar Games

Open-source, self-hosted multiplayer platform for Turkish tabletop and card games (101 Okey, Okey, Tavla, Türk Daması, Satranç, İhaleli Batak, Eşli Batak, Pişti), built for playing with friends. The UI is Turkish.

## Games

All eight games are implemented and available (server registry, `GET /api/games`):

| Game          | Players | Notes                                             |
| ------------- | ------- | ------------------------------------------------- |
| Pişti         | 2 or 4  | partners optional; target 51/101/151              |
| Satranç       | 2       | automatic draws and draw offers                   |
| Türk Daması   | 2       | forced maximal capture, flying kings; draw offers |
| Tavla         | 2       | no doubling cube; mars = 2 points                 |
| Okey          | 4       | private racks, indicator tile                     |
| 101 Okey      | 4       | solo or partners                                  |
| İhaleli Batak | 4       | auction, trump named by the winner, 4/8/12 hands  |
| Eşli Batak    | 4       | partner pooling, minimum bid 7                    |

A `fixture` test game exists only when `ENABLE_TEST_GAMES=true` (refused in production). Rule variants: [docs/DECISIONS.md](docs/DECISIONS.md) D14 and `docs/games/*.md`.

Start locally: `cp .env.example .env`, set `REGISTRATION_MODE=open` (the default is closed), `bun install`, `bun run dev`, open <http://localhost:8080>, register two or more accounts in separate browsers, create a room and start a game.

## Requirements

Bun 1.4+, Docker with Compose v2+.

## Quick start (Docker, hot reload)

```sh
cp .env.example .env    # set NODE_ENV=development, PUBLIC_ORIGIN=http://localhost:8080, replace change-me values, REGISTRATION_MODE=open
bun install
bun run dev             # http://localhost:8080
```

## Host development

```sh
bun run services                        # Postgres :55432 and Redis :56379 on 127.0.0.1
bun run --cwd packages/database migrate:deploy   # with DATABASE_URL from .env
bun run --cwd apps/api dev              # API on :3000 (reads ../../.env)
bun run --cwd apps/web dev              # Vite on :5173; set PUBLIC_ORIGIN=http://localhost:5173
```

## Checks

```sh
bun run lint && bun run typecheck && bun test
bun run test:integration    # needs bun run services + migrations
bun run build               # web bundle + server-only leak check
bun run smoke               # builds and probes the production compose stack
bun run test:e2e            # isolated compose stack (test games on) + two-browser Playwright suite
E2E_BASE_URL=http://localhost:8080 bun run test:e2e   # reuse a running stack (needs ENABLE_TEST_GAMES=true)
```

## Production

`docker compose up -d --build` with a production `.env`. nginx listens on `127.0.0.1:${HTTP_PORT}` for Cloudflare Tunnel.

Checklist: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Docs: [architecture](docs/ARCHITECTURE.md) · [security](docs/SECURITY.md) · [decisions](docs/DECISIONS.md) · [plan](docs/PLAN.md) · [deployment](docs/DEPLOYMENT.md)

License: see repository.
