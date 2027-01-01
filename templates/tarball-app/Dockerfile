# [2026-12-28 10:08 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 — container image of the app: two stages, runs as the non-root `node` user, no secret baked in
#   (DATABASE_URL, JWT_SECRET… come from the environment at run time), healthcheck on the readiness route of the core.
#   Build:  docker build -t my-app:local .        Run with Postgres: docker compose up -d   (compose.yaml)
ARG NODE_VERSION=22-bookworm-slim

# ── build: install the production dependencies (core from the release tarballs in package.json, or from ./vendor/*.tgz)
FROM node:${NODE_VERSION} AS build
ARG PNPM_VERSION=11.17.0
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate
COPY . .
RUN pnpm install --prod --reporter=append-only && rm -rf vendor

# [2026-12-31 07:15 PM Johnny Chu - Chu Hoàng Anh] OB-L2 COMPOSE-BACKUP (backup option B) — the backup image: the CLI (a dev dependency) + the PostgreSQL client tools of the compose server's
#   major (PG_MAJOR, same as compose.yaml's postgres image), for `docker compose run --rm backup instance backup | check | verify | restore`.
#   Built only for the compose `backup` service (profile backup); the app image below stays without pnpm, the CLI or the client tools.
FROM node:${NODE_VERSION} AS backup
ARG PNPM_VERSION=11.17.0
ARG PG_MAJOR=16
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates postgresql-common \
  && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
  && apt-get install -y --no-install-recommends postgresql-client-${PG_MAJOR} \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate
COPY . .
RUN pnpm install --reporter=append-only && rm -rf vendor && mkdir -p /app/backups && chown node:node /app/backups
USER node
ENTRYPOINT ["node_modules/.bin/bizcity"]

# ── runtime: node + the app, nothing else (no pnpm, no build cache)
FROM node:${NODE_VERSION}
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4100 DATA_DIR=/app/data OTEL_SDK_DISABLED=true
WORKDIR /app
COPY --from=build --chown=node:node /app /app
# named volumes start with the owner of these folders, so the non-root user can write run data and the one-time sign-in
RUN mkdir -p /app/data /run/setup && chown node:node /app/data /run/setup
USER node
EXPOSE 4100
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4100)+'/api/v1/system/health/ready').then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "main.mjs"]
