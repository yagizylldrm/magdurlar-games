# syntax=docker/dockerfile:1.7
ARG BUN_IMAGE=oven/bun:1.4.5-slim

FROM ${BUN_IMAGE} AS deps
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
COPY packages/game-engine/package.json packages/game-engine/
COPY packages/database/package.json packages/database/
COPY packages/database/prisma packages/database/prisma
COPY packages/database/prisma.config.ts packages/database/
COPY games/fixture/package.json games/fixture/
COPY games/pisti/package.json games/pisti/
COPY games/satranc/package.json games/satranc/
COPY games/tavla/package.json games/tavla/
COPY games/dama/package.json games/dama/
COPY games/okey/package.json games/okey/
COPY games/batak/package.json games/batak/
RUN bun install --frozen-lockfile --filter '@magdurlar/api'

# Development: sources are bind-mounted over these copies by compose.dev.yaml.
FROM deps AS dev
COPY . .
RUN bun run --cwd packages/database generate && chown -R bun:bun /app
USER bun
ENV NODE_ENV=development
CMD ["bun", "--watch", "apps/api/src/main.ts"]

FROM deps AS build
COPY packages packages
COPY games games
COPY apps/api apps/api
RUN bun run --cwd packages/database generate

FROM ${BUN_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=root:root /app /app
# Deletion journal and restore marker (a named volume, apart from the database). Created here so a new volume
# inherits this owner; the application filesystem itself stays read-only.
RUN mkdir -p /var/lib/magdurlar/ledger && chown bun:bun /var/lib/magdurlar/ledger && chmod 700 /var/lib/magdurlar/ledger
USER bun
EXPOSE 3000
STOPSIGNAL SIGTERM
CMD ["bun", "apps/api/src/main.ts"]
