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
    bun --watch api/src/index.ts &
    api=$!
    (cd web && exec node_modules/.bin/vite) &
    web=$!
    # When one of the two stops, the other one stops too.
    trap 'kill "$api" "$web" 2>/dev/null' EXIT
    trap 'exit 0' INT TERM
    while kill -0 "$api" 2>/dev/null && kill -0 "$web" 2>/dev/null; do sleep 1; done
    kill "$api" "$web" 2>/dev/null
    status=0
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
