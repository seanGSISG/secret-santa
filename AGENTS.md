# Agent guide

Secret Santa is a web app for a family gift exchange. This file is for coding agents that work
on the repository. To help a person install the app, read
[INSTALL.md](INSTALL.md) instead.

## The stack

One Bun workspace with three parts and one lock file:

| Part      | What it is                                                                                                                         |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `web/`    | React, TanStack Router (file routes in `web/src/routes`), TanStack Query, Tailwind, Base UI. Vite.                                 |
| `api/`    | Hono, Better Auth (sign-in by email link), Drizzle on PostgreSQL. Entry `src/index.ts` (Bun, Docker) and `src/vercel.ts` (Vercel). |
| `shared/` | The ArkType schemas of every request and answer, and their types. The web app and the API import them.                             |

Databases: PGlite (PostgreSQL in the process) for development and tests, `neon-http` on Vercel,
`postgres` over TCP for Docker and CI. Mail goes through one transport interface in
`api/src/mail/`. The settings are checked at start in `api/src/env.ts`; `docs/runbook.md` lists
them and describes the production deployment.

## Commands

The tool versions come from `mise.toml`. Run `mise install`, then `bun install`.

| Command          | Result                                                                                |
| ---------------- | ------------------------------------------------------------------------------------- |
| `just dev`       | The API and the web app on <http://localhost:5173>.                                   |
| `just test`      | All tests (Vitest).                                                                   |
| `just lint`      | Biome: format, imports, and mistakes.                                                 |
| `just typecheck` | TypeScript for the web app and the API.                                               |
| `just build`     | The production build of the web app.                                                  |
| `just migrate`   | The migrations on the local PGlite database.                                          |
| `just journey`   | The browser journey against the app on `JOURNEY_DATABASE_URL`. See `docs/runbook.md`. |

Before you push, run `just lint`, `just typecheck`, `just test`, and `just build`. CI runs the
same commands, the tests again on a PostgreSQL server, and the journey.

## The secrecy rule

The app exists to keep one secret: who buys for whom. Every change must keep it.

- A participant may read the exchange, its members who joined, their own assignment, the ideas of
  their own person, and their own ideas. A person who is invited is in the draw under the name
  that the organizer gives them; before they join, only the organizer and their Santa read them.
- The organizer may read the same, plus counts and statuses (who accepted, who started a
  wishlist, who opened, how many gifts are bought). The organizer reads gifts as counts only,
  never next to a name. The two exceptions are the hold-to-view route of all assignments, and
  the preview of the draw before the first draw (pairs that nothing saved, which the organizer
  pins and then uses).
- Nobody may read another person's assignment, the Santa of an idea, or another person's notes.
- After the end of the exchange (by the organizer, or on its own 24 hours after the party), each
  member also reads their own Santa and their own two Elf Mail threads with names: The Reveal.
  Before the end its route answers 404 for every role.
- No mail subject or body and no log line names the person a Santa buys for.

The secrecy test module proves the rule on every API route. A new route without a case in that
module fails the tests.

## Branches and deploys

`v2` is the default branch. Work on a branch and open a pull request into `v2`: the CI runs on
pull requests and on pushes to `v2`, not on other branch pushes. The pull request must be up to
date with `v2`, and its three checks must pass: `Lint, type check, test, build`, `Tests and
migrations on a PostgreSQL server`, and `Journey in a real browser`. A push to `v2` runs the CI
again on the merged tree; when everything passes, it applies the database migrations and deploys
production with the Vercel CLI (`.github/workflows/ci.yml`). Vercel builds nothing on a push by
itself. The tag `v1-final` keeps the last v1 code.

A migration must work with the code of the previous release: production is migrated before the
new code goes live, so the old code serves the new schema meanwhile. Only add (a table, a nullable
column, a column with a default). A drop, a rename, or a `NOT NULL` without a default takes two
releases: first the code stops using the old shape, then a later migration changes it.
Drizzle skips a migration whose journal `when` is not newer than the last applied one, so after
merging `v2`, regenerate yours (`drizzle-kit generate`), never rename it;
`api/src/db/migrations.test.ts` fails on a renamed one.

## Agent skills

### Issue tracker

Issues live in GitHub Issues of this repository. See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See
`docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repository root. See
`docs/agents/domain.md`.
