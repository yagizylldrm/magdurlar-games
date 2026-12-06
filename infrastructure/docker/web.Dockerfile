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
RUN bun install --frozen-lockfile --ignore-scripts --filter '@magdurlar/web'

FROM deps AS dev
COPY . .
RUN chown -R bun:bun /app
USER bun
CMD ["bun", "run", "--cwd", "apps/web", "dev", "--host", "0.0.0.0"]

FROM deps AS build
COPY packages/config packages/config
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN bun run --cwd apps/web build

FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
COPY infrastructure/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY infrastructure/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
