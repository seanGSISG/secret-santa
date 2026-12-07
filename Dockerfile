# The image of the home install: the API and the built web app, on Bun. Docker Compose runs it
# next to PostgreSQL (the postgres driver). See INSTALL.md. Vercel does not use this image.
#
# The final image is distroless: Bun, CA certificates, and the app, without a shell, a package
# manager, or any other program. It runs as an unprivileged user, and the app writes nothing to
# disk, so it runs on a read-only root file system with every capability dropped (see
# docker-compose.yml).
#
# Each base image is pinned by its tag and its digest. To update Bun, change the tag in all three
# `FROM` lines and take each new digest from `docker buildx imagetools inspect oven/bun:<tag>`.

# Builds the web app into web/dist.
FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS build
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
# cache of Bun. The web app is static files: its packages never reach the image. This stage
# uses Debian like the final image (glibc, not the musl of Alpine), so that a package with a
# native part would install the build that runs there.
# `--omit=peer` keeps out the optional peers of better-auth (drizzle-kit, vitest, React, and
# more), which the lock file resolves to the dev dependencies of the workspace: with them, the
# image would carry vite, vitest, and three esbuild binaries that the API never loads.
FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643 AS modules
WORKDIR /app
COPY package.json bun.lock ./
COPY api/package.json api/package.json
COPY web/package.json web/package.json
COPY shared/package.json shared/package.json
RUN bun install --frozen-lockfile --production --omit=peer \
  --filter '@secret-santa/api' --filter '@secret-santa/shared'

FROM oven/bun:1.4.5-distroless@sha256:3a210956422ad81cf7532e1fc1f2eb9275d6ef4c2337a9d25d530f798e80726a
WORKDIR /app
ENV NODE_ENV=production
# The app files belong to root and are read-only for the user that runs the app: the app cannot
# change its own code, even on a root file system that is writable.
# The API needs its modules and the modules of the shared part. The web app is static files.
COPY --from=modules /app/node_modules node_modules
COPY --from=modules /app/api/node_modules api/node_modules
COPY --from=modules /app/shared/node_modules shared/node_modules
COPY api/src api/src
COPY api/drizzle api/drizzle
COPY api/scripts/healthcheck.ts api/scripts/healthcheck.ts
COPY shared/package.json shared/package.json
COPY shared/src shared/src
COPY --from=build /app/web/dist web/dist
# The user `nonroot` of the distroless image, by number, so that Kubernetes can check
# `runAsNonRoot` without reading /etc/passwd.
USER 65532:65532
EXPOSE 3001
# No shell and no wget: Bun itself asks the API for its health (api/scripts/healthcheck.ts).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["/usr/local/bin/bun", "api/scripts/healthcheck.ts"]
ENTRYPOINT ["/usr/local/bin/bun"]
CMD ["api/src/index.ts"]
