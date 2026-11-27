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

| Command          | Result                                                 |
| ---------------- | ------------------------------------------------------ |
| `just dev`       | Starts the API and the web app.                        |
| `just migrate`   | Applies the database migrations to the local database. |
| `just test`      | Runs the tests.                                        |
| `just lint`      | Checks the code for style and mistakes.                |
| `just typecheck` | Checks the types.                                      |
| `just build`     | Builds the web app for production into `web/dist`.     |
