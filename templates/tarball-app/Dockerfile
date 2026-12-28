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
