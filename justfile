# The commands of the project. `just` without a name lists them.
# The tools come from mise (`mise.toml`). If mise is not active in the shell, type
# `mise exec -- just <command>`.

# Lists the commands.
default:
    @just --list

# Starts the API and the web app on http://localhost:5173. Stop both with Ctrl-C.
dev:
    #!/usr/bin/env bash
    set -u
    parent=$PPID
    bun run --cwd api dev &
    api=$!
    bun run --cwd web dev &
    web=$!
    # Stop both when one of them stops, or when `just` itself is gone.
    trap 'kill "$api" "$web" 2>/dev/null' EXIT
    trap 'exit 0' INT TERM
    while kill -0 "$api" 2>/dev/null && kill -0 "$web" 2>/dev/null && kill -0 "$parent" 2>/dev/null; do
        sleep 1
    done
    kill "$api" "$web" 2>/dev/null
    status=0
    # 143 is the exit of a process that this recipe stopped.
    wait "$api" || [ $? -eq 143 ] || status=1
    wait "$web" || [ $? -eq 143 ] || status=1
    exit "$status"

# Applies the database migrations to the local database in `data/pglite`.
migrate:
    bun run migrate

# Runs the tests.
test:
    bun run test

# Checks the style and the imports, and looks for mistakes in the code.
lint:
    bun run lint

# Checks the types of the web app and of the API.
typecheck:
    bun run typecheck

# Builds the web app for production into `web/dist`.
build:
    bun run build

# The journey reads the mail of the deployment from its database: PREVIEW_DATABASE_URL must be set,
# and VERCEL_AUTOMATION_BYPASS_SECRET for a protected preview (both in Bitwarden, see docs/runbook.md).
# Runs the browser journey in Chromium against a deployment, for example the preview of a pull request.
journey url:
    bun run --cwd e2e playwright install chromium
    JOURNEY_URL={{ quote(url) }} bun run journey

# Starts the API in production mode and serves `web/dist` on http://localhost:3001, like the
# Docker image does. Run `just build` first: the API serves the folder only when it exists.
# The checks of production apply, so the database must be a server: set DB_DRIVER and
# DATABASE_URL in the environment (pglite is for development only).
start:
    NODE_ENV=production bun run --cwd api start
