# The image of the deployment: the API and the built web app, on Bun.
# The same image runs on Railway (with the neon-http driver) and at home with Docker Compose
# (with the postgres driver). See docs/runbook.md.

# Builds the web app into web/dist.
FROM oven/bun:1.4.5-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY api/package.json api/package.json
COPY web/package.json web/package.json
COPY shared/package.json shared/package.json
RUN bun install --frozen-lockfile
COPY api api
COPY shared shared
COPY web web
RUN bun run build

# Installs only the production dependencies of the API and of the shared part, without the
# cache of Bun. The web app is static files: its packages never reach the image.
FROM oven/bun:1.4.5-alpine AS modules
WORKDIR /app
COPY package.json bun.lock ./
COPY api/package.json api/package.json
COPY web/package.json web/package.json
COPY shared/package.json shared/package.json
RUN bun install --frozen-lockfile --production \
  --filter '@secret-santa/api' --filter '@secret-santa/shared'

# The final image runs as the user `bun`, not as root.
FROM oven/bun:1.4.5-alpine
WORKDIR /app
ENV NODE_ENV=production
# The API needs its modules and the modules of the shared part. The web app is static files.
COPY --from=modules /app/node_modules node_modules
COPY --from=modules /app/api/node_modules api/node_modules
COPY --from=modules /app/shared/node_modules shared/node_modules
COPY api/src api/src
COPY api/drizzle api/drizzle
COPY shared/package.json shared/package.json
COPY shared/src shared/src
COPY --from=build /app/web/dist web/dist
USER bun
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3001/api/health || exit 1
CMD ["bun", "api/src/index.ts"]
