# Runbook

How Secret Santa v2 runs on free plans (Vercel, Neon) and what to check while
it does. The deployment is live at <https://santa.lsdmt.me> since 2026-12-01.

```
the browser ──> Vercel, one project with two services (secret-santa)
                ├─ web  (Vite build of web/, the pages)
                └─ /api/* ──> api (Hono on the function runtime, api/src/vercel.ts)
                                   └──> Neon (PostgreSQL over HTTPS, project santa)
```

The browser sees one origin, so the session cookie is first-party. At home, the
same app runs as two Docker containers next to their own PostgreSQL
(`docker-compose.yml`).

## The settings

### The API

| Setting        | Values                                               | Where it runs                                        |
| -------------- | ---------------------------------------------------- | ---------------------------------------------------- |
| `PORT`         | a number. Default `3001`.                            | Docker and `just dev` only; Vercel sets its own port |
| `NODE_ENV`     | `production` or unset. No default.                   | set by the runner (Vercel, Dockerfile, `just start`) |
| `DB_DRIVER`    | `pglite`, `neon-http`, `postgres`. Default `pglite`. | see below                                            |
| `DATABASE_URL` | empty, or `postgres://` / `postgresql://`.           | see below                                            |

- `pglite`: development and tests. PostgreSQL inside the process. Never valid in
  production: `readEnv` refuses to start.
- `neon-http`: Vercel. PostgreSQL over HTTPS, one fetch per query, no open
  connection, no timer. The API runs no migrations in this mode.
- `postgres`: a PostgreSQL server over TCP. The home install and the tests in CI.

In production the two settings must be complete: a driver that is not `pglite`
and an address. `readEnv` throws on a half setting.

Settings that arrive with the sign-in (ticket 03): `APP_URL` (the public
address of the app, for links in mails; the session cookie gets `Secure` only
when it starts with `https:`) and `CLIENT_IP_HEADER` (see its own section).

The mail settings. `MAIL_TRANSPORT` picks the transport; production accepts
`graph` or `smtp`, and `readEnv` refuses to start when a setting of that
transport is missing.

| Setting                     | Values                                                                         |
| --------------------------- | ------------------------------------------------------------------------------ |
| `MAIL_TRANSPORT`            | `memory` (default; development and tests, sends nothing), `graph`, or `smtp`   |
| `MAIL_FROM`                 | the sender address. Required for `graph` and `smtp`.                           |
| `AZURE_EMAIL_TENANT_ID`     | `graph` only, required: the Microsoft 365 tenant                               |
| `AZURE_EMAIL_CLIENT_ID`     | `graph` only, required: the app registration                                   |
| `AZURE_EMAIL_CLIENT_SECRET` | `graph` only, required: its client secret                                      |
| `SMTP_HOST`                 | `smtp` only, required: for example `smtp.gmail.com`                            |
| `SMTP_PORT`                 | `smtp` only: `587` (default) or `465`; another port for a local relay          |
| `SMTP_USER`                 | `smtp` only: the sign-in name. Set it with `SMTP_PASS`, or leave both empty    |
| `SMTP_PASS`                 | `smtp` only: the password (for Gmail, an app password). Never logged           |

The TLS rule of `smtp` follows the port: `465` uses TLS from the first byte,
`587` uses STARTTLS and refuses to send when the server does not offer it, and
any other port (25, 2525, a local catcher) uses STARTTLS when the server offers
it. The certificate of the server is always checked. For Gmail: turn on 2-step
verification, make an app password, and set `SMTP_HOST=smtp.gmail.com`,
`SMTP_USER` and `MAIL_FROM` to the Gmail address, `SMTP_PASS` to the app
password.

### Vercel

One project, `secret-santa` in the team `lsdmt`, built from one repository.
`vercel.json` at the root holds the whole model:

- `web`: root `web`, framework `vite`, install from the repository root with
  `bun install --frozen-lockfile`, build `bun run build`, output `dist`, and its
  own rewrite of every path that matches no file to `/index.html` (the router
  of the web app owns deep links).
- `api`: root `api`, the same install, `entrypoint: src/vercel.ts` (the
  web-standard `fetch` handler; `api/src/index.ts` stays the entry of Docker and
  `just dev`).
- Top-level rewrites, most specific first: `/api/(.*)` to `api`, `/(.*)` to
  `web`. No service calls another, so there are no bindings.
- Top-level headers: the content security policy of the pages, HSTS, nosniff,
  and the cache rules (`immutable` for `/assets/*`, `no-cache` for the rest).

The Node version comes from `engines.node` in `package.json` (`24.22.3`).
Vercel offers majors only (26.x, 24.x, 22.x) and runs the latest 24.x; the
build accepts the exact pin.

The environment variables of the project (production; the values live in
Bitwarden, folder `Claude-CLI`):

| Variable                    | Value                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `NODE_ENV`                  | `production`                                                                                 |
| `APP_URL`                   | `https://santa.lsdmt.me`                                                                     |
| `BETTER_AUTH_SECRET`        | 48 random bytes, base64 (item `Secret Santa v2 production secrets`)                          |
| `MAIL_TRANSPORT`            | `graph`                                                                                      |
| `AZURE_EMAIL_TENANT_ID`     | item `Secret Santa v2 mail (lsdmt.me Graph sender)`, field `Tenant ID`                       |
| `AZURE_EMAIL_CLIENT_ID`     | the same item, the user name field                                                           |
| `AZURE_EMAIL_CLIENT_SECRET` | the same item, the password field                                                            |
| `MAIL_FROM`                 | `sean@lsdmt.me`                                                                              |
| `DB_DRIVER`                 | `neon-http`                                                                                  |
| `DATABASE_URL`              | the **pooled** Neon string (item `Neon connection string (Secret Santa v2)`, password field) |
| `CLIENT_IP_HEADER`          | `x-forwarded-for` (see its own section)                                                      |

Deploying is by CLI from a checkout of `v2` (the same command that made the
first deployment; that one ran from the deploy branch before its merge):

```sh
vercel --scope team_o1cLCbvLJh7W20Xv7m5s0UKh deploy --prod
```

The project has no Git connection yet, so a push alone deploys nothing. To let
every push to `v2` deploy: `vercel git connect` (a decision for Sean).

### Neon

Project `santa` (id `fancy-pond-41768116`), org `org-rough-lake-77935923`,
region `aws-us-east-2`, PostgreSQL 18. The default branch is `production`, the
database is `neondb`, the role is `neondb_owner`. Both connection strings are in
the Bitwarden item `Neon connection string (Secret Santa v2)`: the pooled one
(`-pooler` in the host) in the password field, the direct one in a hidden
field.

### GitHub

| Secret                    | Value                                                |
| ------------------------- | ---------------------------------------------------- |
| `PRODUCTION_DATABASE_URL` | the **direct** (unpooled) connection string of Neon. |

The job `production-migrations` in the CI applies the migrations to the
production database on each push to `v2`. When the secret is not set, the job
prints one line and does nothing.

### The domain (DNS on Cloudflare)

The zone `lsdmt.me` is on Cloudflare. Two records make the app reachable:

| Record | Name      | Content                                                | Proxy    |
| ------ | --------- | ------------------------------------------------------ | -------- |
| CNAME  | `santa`   | `8e6ec012008a2129.vercel-dns-017.com`                  | DNS only |
| TXT    | `_vercel` | `vc-domain-verify=santa.lsdmt.me,8b009eaf01fe1702fbd6` | —        |

The TXT record proves to Vercel that this team may use the subdomain (the apex
`lsdmt.me` is registered to a different Vercel account of Sean). The CNAME is
the target Vercel assigned to this project — **not** `cname.vercel-dns.com`,
and **not** proxied: the proxy of Cloudflare breaks the domain check of Vercel.

## The order of the steps

What one person did on 2026-12-01 (the reference for a second deployment):

1. **Neon.** Create the project, take the two strings of the default branch,
   store them in Bitwarden.
2. **The migrations.** From a checkout, with the direct string:
   `DATABASE_URL=<direct string> mise exec -- bun run migrate:server`. From now
   on the CI job does this on each push to `v2`.
3. **Vercel.** `vercel project create secret-santa`, `vercel link --yes`, set
   the environment variables (`vercel env add <name> production`), then
   `vercel deploy --prod`. Check
   `https://santa.lsdmt.me/api/health` answers `{"status":"ok","database":"ok"}`.
4. **The domain.** Add `santa.lsdmt.me` to the project, create the two DNS
   records above on Cloudflare, then `vercel domains verify santa.lsdmt.me`.
5. **The GitHub secret.** `gh secret set PRODUCTION_DATABASE_URL` with the
   direct string, then re-run the CI on the head of `v2`.

## The connection string of Neon

The API uses the **pooled** string (the host with `-pooler`): each query is one
HTTPS request, and the pooler of Neon multiplexes many short requests over few
PostgreSQL sessions. The direct string would spend one session per request and
can exhaust the connection limit of a small compute.

The role (user) in the string is the one that owns the database, the role that
Neon creates with the project (`neondb_owner`). Reason: the API reads and
writes every table, and only the owner role has that right by default.

The migrations use the **direct** string, because schema changes need a direct
session (Neon lists migrations among the operations that the pooler does not
support).

## The free plans and their limits

There is no trial anywhere in this deployment: both plans are free with no
end date. What the plans limit:

- **Vercel (Hobby).** One function size (2 GB RAM, 1 vCPU), a maximum duration
  of 300 seconds per request, an uncompressed bundle limit of 250 MB per
  function. The API is a small function and holds no connection, so it fits.
- **Neon (Free).** 100 CU-hours of compute per project each month; the compute
  suspends after 5 minutes without requests (the first request after a pause is
  slower); 1 GB of storage per project; 10 branches per project; 5 GB of
  egress per month. When the compute hours run out, the database suspends until
  the next month. The data is never deleted.

Nothing to pay, nothing to switch, no credit to watch on Vercel. The one number
to look at through the season is the compute usage of Neon (console → project →
Usage). A family draw uses a fraction of the budget: each request wakes the
compute for a second or two.

## The days to check the usage of Neon

Look at Usage in the Neon console of the project `santa`:

- Friday 2026-12-04, before the draw day (Saturday 2026-12-05)
- Monday 2026-12-07
- Monday 2026-12-14, and Monday 2026-12-21

If the compute hours end early, the site answers 503 on `/api/health` until the
next month. Nothing is lost: the data stays in Neon.

## Backup and restore

- **A branch before the draw.** In the Neon console: Branches → Create branch
  (a copy of the database at that moment) → name it `before-draw-<date>`. Do
  this on the day of the draw, before anyone presses Draw. The free plan holds
  10 branches; delete old ones when needed.
- **A weekly dump in December.** On Sean's computer, with `pg_dump` installed:
  `pg_dump "<direct connection string>" -f secret-santa-$(date +%F).sql`.
  Keep the file outside the repository. It holds the data of the family.
- **Restore.** Restore into a **new branch** first, never over the running
  database: create a branch in Neon, take its direct string, then
  `psql "<direct string of the new branch>" -f secret-santa-<date>.sql`.
  Check the app against the branch (point `DATABASE_URL` of a local run at it,
  `DB_DRIVER=neon-http` or `postgres`). When it is good, point the Vercel
  variable `DATABASE_URL` at the branch and redeploy.

## A preview deployment and its own database branch

A pull request can get a preview URL on Vercel once the repository is connected
(the Git connection is a decision for Sean; CLI deployments have no previews).
A preview must not use the production database. The way to give each preview
its own database is the **Neon integration in Vercel** (Vercel → project →
Integrations → Neon): it creates a database branch per preview and sets
`DATABASE_URL` for the preview. Until that is set up, keep previews pointed at
a throwaway branch, not at the `production` branch.

## The header of the address of the client

The setting `CLIENT_IP_HEADER` names the header that holds the address of the
client, or empty (the API then reads the address of the connection). The rate
limits of the sign-in depend on it.

| Deployment       | Value                                                      |
| ---------------- | ---------------------------------------------------------- |
| Vercel           | `x-forwarded-for` — set on 2026-12-01, per the Vercel docs |
| The home install | empty                                                      |

`x-forwarded-for` is set by the proxy of Vercel, and its first entry is the
address of the person (the API reads the first entry only; a client cannot
forge the header, because the proxy overwrites it). The value was chosen from
the documentation and has not been measured on the deployment. To measure it
later, the test needs **two different networks** (a phone on mobile data and
the home network, for example): send 50 sign-in link requests with 50
different addresses from network A in 15 minutes, then one request from
network B. When the header works, the request from B is allowed (B has its own
bucket). When the header is absent, all clients share one bucket and the
request from B answers 429. The link requests also burn a little of the mail
budget, so do this once, in a quiet hour. Remove nothing after the test; the
buckets empty themselves.

## What never goes into a file or a log

No connection string, no password, no mail credential in the repository, in a
log line, or in the Docker image. The image contains no `.env` (the
`.dockerignore` keeps it out). The API logs errors, never setting values. The
places for the secrets are the Bitwarden vault, the environment of the Vercel
project, and the GitHub secret.
