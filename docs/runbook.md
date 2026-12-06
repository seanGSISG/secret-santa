# Runbook

How Secret Santa v2 runs on free plans (Vercel, Neon) and what to check while
it does.

```
the browser ──> Vercel production project, two services
                ├─ web  (Vite build of web/, the pages)
                └─ /api/* ──> api (Hono on the function runtime, api/src/vercel.ts)
                                   └──> Neon (PostgreSQL over HTTPS)
```

The browser sees one origin, so the session cookie is first-party. At home, the
same app runs as two Docker containers next to their own PostgreSQL
(`docker-compose.yml`).

To install a copy of your own, read [INSTALL.md](../INSTALL.md): it needs one
Vercel project. This file adds a second project for the previews and the browser
journey that guards each deploy. Values in angle brackets (`<team>`,
`<your domain>`, `<production project>`) are those of your own deployment.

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

`ORGANIZER_EMAILS` (ticket 22) turns on the invite-only mode: the addresses,
separated by commas, that may create an exchange and send invite mails. With a
list, a sign-in link goes only to those addresses, to people with an unexpired
invite and to members of an exchange, and the library makes no new account for
any other address (an existing account keeps working). A value that names no
address stops the API at start. Every answer of `POST /api/auth/link` then
takes at least 2 seconds, so that a refused address (no mail) gets the same
answer after the same time as an allowed one. The limit: a mail that takes
longer, or fails (500), still shows on an allowed address only. Empty or unset:
the open mode, where anyone may sign in and create an exchange. A public
deployment sets it to the address of its owner.

The mail settings. `MAIL_TRANSPORT` picks the transport; production accepts
`graph` or `smtp`, and `readEnv` refuses to start when a setting of that
transport is missing.

| Setting                     | Values                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `MAIL_TRANSPORT`            | `memory` (default; development and tests, sends nothing), `graph`, `smtp`, or `outbox` |
| `MAIL_FROM`                 | the sender address. Required for `graph` and `smtp`.                                   |
| `AZURE_EMAIL_TENANT_ID`     | `graph` only, required: the Microsoft 365 tenant                                       |
| `AZURE_EMAIL_CLIENT_ID`     | `graph` only, required: the app registration                                           |
| `AZURE_EMAIL_CLIENT_SECRET` | `graph` only, required: its client secret                                              |
| `SMTP_HOST`                 | `smtp` only, required: for example `smtp.gmail.com`                                    |
| `SMTP_PORT`                 | `smtp` only: `587` (default), `465`, or another port with STARTTLS                     |
| `SMTP_USER`                 | `smtp` only: the sign-in name. Set it with `SMTP_PASS`, or leave both empty            |
| `SMTP_PASS`                 | `smtp` only: the password (for Gmail, an app password). Never logged                   |

Every `smtp` mail travels over TLS, because the sign-in link in it is a
credential: port `465` uses TLS from the first byte, and any other port uses
STARTTLS and refuses to sign in or send when the server does not offer it. The
certificate of the server is always checked. For Gmail: turn on 2-step
verification, make an app password, and set `SMTP_HOST=smtp.gmail.com`,
`SMTP_USER` and `MAIL_FROM` to the Gmail address, `SMTP_PASS` to the app
password.

A fourth transport, `outbox`, is for a Vercel preview only: each mail goes into
the table `outbox` instead of a mailbox, so that the browser journey can read
it. In production `readEnv` refuses it, with one exception: a Vercel preview
(`VERCEL_ENV=preview`, set by Vercel). On a preview an empty `APP_URL` becomes
`https://$VERCEL_URL`, the host of that deployment.

### Vercel

Two projects in one Vercel team build the same repository, both connected to
it with the production branch `v2` and the framework `services`. An ignored
build step (`commandForIgnoringBuildStep`) splits the work: exit 0 skips the
build, exit 1 runs it.

| Project                | Builds                       | Ignored build step                                                     |
| ---------------------- | ---------------------------- | ---------------------------------------------------------------------- |
| `<production project>` | production: pushes to `v2`   | `if [ "$VERCEL_GIT_COMMIT_REF" = "v2" ]; then exit 1; else exit 0; fi` |
| `v2`                   | previews: every other branch | `if [ "$VERCEL_GIT_COMMIT_REF" = "v2" ]; then exit 0; else exit 1; fi` |

The production project holds the domain of the app and the production
environment below. `v2` holds the preview environment (see "The preview
deployments and the browser journey"); the journey workflow accepts only
deployment addresses of a project with that name, in the team that the GitHub
variable `VERCEL_TEAM` names. `vercel.json` at the root holds the model of
both:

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
  and the cache rules (`immutable` for `/assets/*` and `/mail/*`, `no-cache`
  for the rest). `/mail/*` holds the pictures of the mails (`web/public/mail`):
  a mail program loads them from another origin, so they alone carry
  `Cross-Origin-Resource-Policy: cross-origin`; every other file carries
  `same-origin`. `api/src/static.ts` sends the same headers at home.

The Node version comes from `engines.node` in `package.json` (`24.22.3`).
Vercel offers majors only (26.x, 24.x, 22.x) and runs the latest 24.x; the
build accepts the exact pin.

The environment variables of the production project (keep the values in a
password manager):

| Variable                       | Value                                   |
| ------------------------------ | --------------------------------------- |
| `NODE_ENV`                     | `production`                            |
| `APP_URL`                      | `https://<your domain>`                 |
| `BETTER_AUTH_SECRET`           | 48 random bytes, base64                 |
| `MAIL_TRANSPORT`               | `graph` or `smtp`                       |
| `MAIL_FROM`                    | the sender address                      |
| the settings of that transport | see the mail settings above             |
| `DB_DRIVER`                    | `neon-http`                             |
| `DATABASE_URL`                 | the **pooled** Neon string              |
| `CLIENT_IP_HEADER`             | `x-forwarded-for` (see its own section) |

Each push to `v2` deploys production: the production project builds it and
assigns the domain. A change reaches `v2` only through a pull request with a
green browser journey (see below).

**Rollback.** Promote the previous production deployment: Vercel → the
production project → Deployments → the last good production deployment →
Promote (or `vercel promote <deployment-url> --scope <team>`).
The domain moves at once; nothing is built. Then revert the bad change on `v2`
with a pull request, so that the next push does not bring it back.

### Neon

One project, PostgreSQL 18. Its default branch holds the production data, in
the database `neondb` with the role `neondb_owner` that Neon creates with the
project. Keep both connection strings of the branch in a password manager: the
pooled one (`-pooler` in the host) for the API, the direct one for the
migrations (see "The connection string of Neon").

### GitHub

| Secret                            | Value                                                            |
| --------------------------------- | ---------------------------------------------------------------- |
| `PRODUCTION_DATABASE_URL`         | the **direct** (unpooled) connection string of Neon.             |
| `PREVIEW_DATABASE_URL`            | the **direct** string of the Neon branch `preview` (see below).  |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | the Protection Bypass for Automation of the Vercel project `v2`. |

The job `production-migrations` in the CI applies the migrations to the
production database on each push to `v2`. When the secret is not set, the job
prints one line and does nothing.

The repository variable `VERCEL_TEAM` holds the slug of the Vercel team (the
`<team>` in `v2-<id>-<team>.vercel.app`). The journey refuses to run without it.

### The domain

Add the domain to the production project. Vercel then names the DNS records it
needs (`vercel domains inspect <your domain>`):

- A CNAME from the name of the app to the target that Vercel assigns to the
  project. Use that target, **not** `cname.vercel-dns.com`. On Cloudflare, set
  the record to "DNS only": the proxy of Cloudflare breaks the domain check of
  Vercel.
- A TXT record `_vercel`, only when another Vercel account holds the apex
  domain. It proves to Vercel that this team may use the subdomain.

## The order of the steps

The order for a new deployment:

1. **Neon.** Create the project, take the two strings of the default branch,
   store them in a password manager.
2. **The migrations.** From a checkout, with the direct string:
   `DATABASE_URL=<direct string> mise exec -- bun run migrate:server`. From now
   on the CI job does this on each push to `v2`.
3. **Vercel.** `vercel project create <production project>`, `vercel link --yes`,
   set the environment variables (`vercel env add <name> production`), then the
   first deployment (`vercel deploy --prod`). Check that
   `https://<your domain>/api/health` answers `{"status":"ok","database":"ok"}`.
4. **The domain.** Add `<your domain>` to the project, create the DNS records
   above, then `vercel domains verify <your domain>`.
5. **The GitHub secret.** `gh secret set PRODUCTION_DATABASE_URL` with the
   direct string, then re-run the CI on the head of `v2`.
6. **The Git connection.** Connect both projects to the repository with the
   production branch `v2`, and set their ignored build steps (the table in
   "Vercel" above). From then on a push to `v2` deploys production. Then the
   preview environment of `v2` (see "The preview deployments and the browser
   journey").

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

## When to check the usage of Neon

Look at Usage in the Neon console of the project once a week through December,
and on the day before the draw.

If the compute hours end early, the site answers 503 on `/api/health` until the
next month. Nothing is lost: the data stays in Neon.

## Backup and restore

- **A branch before the draw.** In the Neon console: Branches → Create branch
  (a copy of the database at that moment) → name it `before-draw-<date>`. Do
  this on the day of the draw, before anyone presses Draw. The free plan holds
  10 branches; delete old ones when needed.
- **A weekly dump in December.** On your own computer, with `pg_dump` installed:
  `pg_dump "<direct connection string>" -f secret-santa-$(date +%F).sql`.
  Keep the file outside the repository. It holds the data of the family.
- **Restore.** Restore into a **new branch** first, never over the running
  database: create a branch in Neon, take its direct string, then
  `psql "<direct string of the new branch>" -f secret-santa-<date>.sql`.
  Check the app against the branch (point `DATABASE_URL` of a local run at it,
  `DB_DRIVER=neon-http` or `postgres`). When it is good, point the Vercel
  variable `DATABASE_URL` at the branch and redeploy.

## The preview deployments and the browser journey

The Vercel project `v2` builds only previews: its ignored build step skips the
ref `v2` (production is the other project), and every other branch push gets a
preview deployment. The workflow `.github/workflows/journey.yml` runs one
journey in Chromium (`e2e/journey.ts`) against the preview of each pull request
into `v2`: it waits for the preview of the head commit, migrates the preview
database, and drives the critical path. Its check `Journey in a real browser`
is required on `v2`, so a change reaches `v2`, and so production, only with a
green journey.

What the previews need (keep the values in a password manager):

- **A database of their own.** A Neon branch `preview` of the same project:
  schema only, no data of the family. All previews share it; each journey run
  makes its own exchange with its own addresses, so runs never meet. The journey
  job migrates it before each run.
- **The preview environment of the project `v2`** (target Preview only):

  | Variable             | Value                              |
  | -------------------- | ---------------------------------- |
  | `NODE_ENV`           | `production`                       |
  | `DB_DRIVER`          | `neon-http`                        |
  | `DATABASE_URL`       | the **pooled** string of `preview` |
  | `BETTER_AUTH_SECRET` | its own 48 random bytes, base64    |
  | `MAIL_TRANSPORT`     | `outbox`                           |
  | `CLIENT_IP_HEADER`   | `x-forwarded-for`                  |

  `APP_URL` is not set: the API takes the host of the deployment. Open a
  preview by its deployment address (`v2-<id>-<team>.vercel.app`), not by the
  branch alias, or the sign-in refuses the origin.

- **A way past the Vercel login.** The previews have Vercel Authentication
  (`all_except_custom_domains`). The project has a Protection Bypass for
  Automation; the journey sends it once per browser and gets the bypass cookie.
- **GitHub deployments.** The setting `gitProviderOptions.createDeployments`
  of the project `v2` is `enabled` (on the production project it stays
  `disabled`), so Vercel reports each preview to GitHub (environment
  `Preview`, creator `vercel[bot]`, address `https://v2-<id>-<team>.vercel.app`;
  the workflow takes no other). The workflow reads the address of the preview from there
  with the `GITHUB_TOKEN` alone; no Vercel token is in GitHub.
- **Branch protection on `v2`.** The required status check
  `Journey in a real browser` of GitHub Actions, `strict` (a pull request must
  be up to date with `v2`, so the journey ran on the tree that the merge
  deploys), and `enforce_admins` on (an admin merge waits for it too).

Run the journey by hand against any preview. First put two values from your
password manager into the environment: `PREVIEW_DATABASE_URL` (the direct
string of the Neon branch `preview`) and `VERCEL_AUTOMATION_BYPASS_SECRET` (the
Protection Bypass for Automation of the project `v2`). Then:

```sh
mise exec -- just journey https://v2-<id>-<team>.vercel.app
```

If the preview database drifts (for example a migration of a closed pull
request), reset it: drop the schemas `public` and `drizzle` of the branch
`preview`, create `public` again, and run
`DATABASE_URL=<direct string of preview> mise exec -- bun run migrate:server`.

## The header of the address of the client

The setting `CLIENT_IP_HEADER` names the header that holds the address of the
client, or empty (the API then reads the address of the connection). The rate
limits of the sign-in depend on it.

| Deployment       | Value                                  |
| ---------------- | -------------------------------------- |
| Vercel           | `x-forwarded-for`, per the Vercel docs |
| The home install | empty                                  |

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
places for the secrets are a password manager, the environment of the Vercel
project, and the GitHub secrets.
