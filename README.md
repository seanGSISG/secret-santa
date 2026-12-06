# Secret Santa

A small web app for a family gift exchange.

## v2 is in development on this branch

Branch `v2` holds the new version. It is not ready for use. The version that runs today is on branch `main`. It is also on branch `stabilize-v1`, with security fixes.

## Run the development build

You need [mise](https://mise.jdx.dev). It installs Bun, Node, just, and actionlint at the versions in `mise.toml`.

```sh
mise install
bun install
mise exec -- just dev
```

Then open <http://localhost:5173>. The API listens on <http://localhost:3001>.
The first start creates the local database in `data/pglite`. It is PostgreSQL that runs inside the API (PGlite), so you need no Docker.

If mise is active in your shell, you can type `just dev`.

## Commands

| Command              | Result                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `just dev`           | Starts the API and the web app.                                                                                                   |
| `just migrate`       | Applies the database migrations to the local database.                                                                            |
| `just test`          | Runs the tests.                                                                                                                   |
| `just lint`          | Checks the code for style and mistakes.                                                                                           |
| `just typecheck`     | Checks the types.                                                                                                                 |
| `just build`         | Builds the web app for production into `web/dist`.                                                                                |
| `just start`         | Runs the API in production mode and serves `web/dist` (build first). Needs a database server: set `DB_DRIVER` and `DATABASE_URL`. |
| `just journey <url>` | Runs the browser journey in Chromium against a deployment. See [docs/runbook.md](docs/runbook.md).                                |

## Run it at home (v2)

Two Docker containers: the app and its PostgreSQL. You need [Docker](https://docs.docker.com/get-docker/).

```sh
cp .env.example .env
docker compose up --build -d
docker compose exec app wget -qO- http://localhost:3001/api/health
```

Then open <http://localhost:3001>. The data of your family stays in the Docker
volume `db-data` on your machine. `docker compose down` stops the app; add
`-v` and the data is gone with it.

The `.env` file next to `docker-compose.yml` holds the settings that the Compose
file does not set. Nothing in it is required today. A home install runs on plain
HTTP: from ticket 03 on, set `APP_URL=http://<address>:3001` in it, and the
session cookie works without HTTPS. See `.env.example`.

## Deployment

The app runs on free plans at [santa.lsdmt.me](https://santa.lsdmt.me): one
Vercel project (`secret-santa`) with two services from this repository — the
web app (Vite) and the API (Hono on the Vercel function runtime) — and
PostgreSQL on Neon. The browser talks to one address; the project routes
`/api/*` to the API service and everything else to the web app. Every file for
this is in the repository (`api/src/vercel.ts`, `vercel.json`, the CI), and
[docs/runbook.md](docs/runbook.md) lists the settings, the steps, and the
checks for each month of the season.

## License

[MIT](LICENSE)
