# Runbook

How Secret Santa v2 runs on free plans (Vercel, Railway, Neon) and what to check
while it does. The deployment itself needs the sign-ins of Sean. Until then, this
page is the plan that the files in this repository already support.

```
the browser ──> Vercel (the web app, web/dist)
              └─ /api/* ──> Railway (the API, one Bun container) ──> Neon (PostgreSQL, over HTTPS)
```

The browser sees one origin, so the session cookie is first-party. At home, the
same Docker image runs next to its own PostgreSQL (`docker-compose.yml`).

## The settings

### The API

| Setting        | Values                                               | Where it runs                                         |
| -------------- | ---------------------------------------------------- | ----------------------------------------------------- |
| `PORT`         | a number. Default `3001`.                            | everywhere                                            |
| `NODE_ENV`     | `production` or unset. No default.                   | set by the runner (Dockerfile, Compose, `just start`) |
| `DB_DRIVER`    | `pglite`, `neon-http`, `postgres`. Default `pglite`. | see below                                             |
| `DATABASE_URL` | empty, or `postgres://` / `postgresql://`.           | see below                                             |

- `pglite`: development and tests. PostgreSQL inside the process. Never valid in
  production: `readEnv` refuses to start.
- `neon-http`: Railway. PostgreSQL over HTTPS, one fetch per query, no open
  connection, no timer. The API runs no migrations in this mode.
- `postgres`: a PostgreSQL server over TCP. The home install and the tests in CI.

In production the two settings must be complete: a driver that is not `pglite`
and an address. `readEnv` throws on a half setting.

Settings that arrive with ticket 03: `APP_URL` (the public address of the app,
for links in mails; the session cookie gets `Secure` only when it starts with
`https:`) and `CLIENT_IP_HEADER` (see its own section). The mail settings come
with the same ticket.

### Vercel

| Setting      | Value                                                                                   |
| ------------ | --------------------------------------------------------------------------------------- |
| `API_ORIGIN` | the address of the Railway service, `https://<name>.up.railway.app`. No trailing slash. |

`vercel.json` in the repository root holds everything else: the build command,
`web/dist` as the output, the rewrite of `/api/*` to `${API_ORIGIN}`, the
security headers of the pages and the assets, and the cache rules.

The Node version of Vercel comes from `engines.node` in `package.json` (today
`24.22.3`, the version of `mise.toml`). If Vercel refuses that version on the
first deploy, set it to the closest version that Vercel offers.

### GitHub

| Secret                    | Value                                                |
| ------------------------- | ---------------------------------------------------- |
| `PRODUCTION_DATABASE_URL` | the **direct** (unpooled) connection string of Neon. |

The job `production-migrations` in the CI applies the migrations to the
production database on each push to `v2`. When the secret is not set, the job
prints one line and does nothing.

### The home install (Docker Compose)

`docker-compose.yml` sets `DB_DRIVER=postgres`, the `DATABASE_URL` of the `db`
service, and `NODE_ENV=production`. The file `.env` next to it holds the rest:
today nothing is required; `APP_URL=http://<address>:3001` arrives with ticket 03
(plain HTTP, so no `Secure` on the cookie). See `.env.example`.

## The order of the steps

One person, in this order. Each step needs only the one before it.

1. **Neon.** Sign in at <https://neon.tech>, create a project. In "Connect" copy
   both strings: the **pooled** one (host with `-pooler`) and the **direct** one
   (no `-pooler`). Create the GitHub secret `PRODUCTION_DATABASE_URL` with the
   direct string (Settings → Secrets and variables → Actions).
2. **Railway.** Sign in at <https://railway.com>, create a project from this
   GitHub repository. Railway builds the `Dockerfile`. Set the variables:
   `DB_DRIVER=neon-http`, `DATABASE_URL=<the pooled string of Neon>`,
   `PORT=3001`. Deploy. Check `https://<service>.up.railway.app/api/health`
   answers `{"status":"ok","database":"ok"}`.
3. **Vercel.** Sign in at <https://vercel.com>, import the repository. Vercel
   reads `bun.lock` and `vercel.json` on its own. Set the environment variable
   `API_ORIGIN` to the address of the Railway service. Deploy. The production
   address is the one of this deployment.
4. **The migrations.** Push to `v2` once more (or re-run the job
   `production-migrations`): the CI applies the migrations of `api/drizzle` to
   the production database over the direct string.

Write the end date of the Railway trial into the section below on the day of the
sign-in.

## The connection string of Neon

The API uses the **pooled** string (the host with `-pooler`): each query is one
HTTPS request, and the pooler of Neon multiplexes many short requests over few
PostgreSQL sessions. The direct string would spend one session per request and
can exhaust the connection limit of a small compute.

The role (user) in the string is the one that owns the database, the role that
Neon creates with the project (`neondb_owner` unless it was renamed). Reason: the
API reads and writes every table, and only the owner role has that right by
default. Any role with a password works through the pooler; a limited role would
need grants first.

The migrations use the **direct** string, because schema changes need a direct
session (Neon lists migrations among the operations that the pooler does not
support).

## The Railway trial and the Free plan

- A new Railway account starts with a trial that ends **30 days after the
  sign-in**. Trial end: **____________ (write the date here on the day of the
  sign-in).** When the trial ends, the service stops.
- To switch: in Railway, open the project → Settings → Usage Plan → switch the
  workspace to the **Free** plan, then redeploy the service.
- The Free plan includes a small monthly credit ($1 at the time of writing) and
  sleeps a service after 5 to 10 minutes without requests. The API holds no open
  connection and starts no timer, so it sleeps well. The first request after a
  pause is slower (Neon sleeps after 5 minutes as well).

## The days to check the credit of Railway

Look at Usage in the Railway workspace. Each Monday of the season, and the day
before the draw:

- Monday 2026-11-30
- Friday 2026-12-04, before the draw day (Saturday 2026-12-05)
- Monday 2026-12-07
- Monday 2026-12-14
- Monday 2026-12-21

When the credit is used before the end of the month, the service stops until the
next cycle. Nothing is lost: the data lives on Neon.

## Backup and restore

- **A branch before the draw.** In the Neon console: Branches → Create branch
  (a copy of the database at that moment) → name it `before-draw-2026-12-05`.
  Do this on the day of the draw, before anyone presses Draw.
- **A weekly dump in December.** On Sean's computer, with `pg_dump` installed:
  `pg_dump "<direct connection string>" -f secret-santa-$(date +%F).sql`.
  Keep the file outside the repository. It holds the data of the family.
- **Restore.** Restore into a **new branch** first, never over the running
  database: create a branch in Neon, take its direct string, then
  `psql "<direct string of the new branch>" -f secret-santa-<date>.sql`.
  Check the app against the branch (point `DATABASE_URL` of a local run at it,
  `DB_DRIVER=neon-http` or `postgres`). When it is good, point the Railway
  service at the branch and redeploy.

## A preview deployment and its own database branch

A pull request on Vercel gets a preview URL. It must not use the production
database. The way to give each preview its own database is the **Neon
integration in Vercel** (Vercel → project → Integrations → Neon). It needs the
sign-in; it creates a database branch per preview and sets `DATABASE_URL` for
the preview. Until it is set up, keep the rewrite of the preview pointed at a
throwaway branch, not at the production branch.

## The header of the address of the client

Ticket 03 adds the setting `CLIENT_IP_HEADER`: the name of the header that holds
the address of the client, or empty (then the API reads the address of the
connection). The rate limits of the sign-in depend on it.

| Deployment       | Value                                                                             |
| ---------------- | --------------------------------------------------------------------------------- |
| Vercel + Railway | probably `x-vercel-forwarded-for` — **verify on the first deployment**, see below |
| Railway alone    | `x-forwarded-for`                                                                 |
| The home install | empty                                                                             |

This is a fact to check, not a fact known. The security review of the sign-in
found that the first address of `x-forwarded-for` is probably the address of the
proxy of Vercel on the real deployment. On the first deployment: send one request
through the Vercel address, read the two headers once in the log of a test route
or of the request, then set the value in the variables of the Railway service.
After that, remove the temporary logging. Never log the value of a setting.

## What never goes into a file or a log

No connection string, no password, no mail credential in the repository, in a
log line, or in the Docker image. The image contains no `.env` (the
`.dockerignore` keeps it out). The API logs errors, never setting values.
