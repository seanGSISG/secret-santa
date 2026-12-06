# Runbook

How Secret Santa v2 runs on Vercel and Neon and what to check while it does.
The free plans of both are enough (see "The plans and their limits").

```
the browser ──> Vercel production project, two services
                ├─ web  (Vite build of web/, the pages)
                └─ /api/* ──> api (Hono on the function runtime, api/src/vercel.ts)
                                   └──> Neon (PostgreSQL over HTTPS)
```

The browser sees one origin, so the session cookie is first-party. At home, the
same app runs as two Docker containers next to their own PostgreSQL
(`docker-compose.yml`).

To install a copy of your own, read [INSTALL.md](../INSTALL.md). This file
adds the CI that guards and makes each deploy. Values in angle brackets
(`<team>`, `<your domain>`, `<production project>`) are those of your own
deployment.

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

`BLOB_READ_WRITE_TOKEN` (optional) is the read-write token of a private Vercel
Blob store that holds the images of the character avatars, one WebP per id of
`CHARACTER_AVATARS` (`shared/src/avatars.ts`) at `avatars/characters/<id>.webp`,
512 × 512 with the face inside the center circle. Linking the store to the
project in Vercel sets the token. The images stay out of this repository (they
are licensed to the owner of a deployment): `GET /api/avatars` lists the
characters to a signed-in person, and `GET /api/avatars/:id` streams one image
with its ETag and a private one-day cache. Empty or unset: no avatar storage,
the list is empty and the picker offers the colors only. The picker is the sheet
behind the avatar on the profile, and a part of the sheet of an invited person
under Organize.

A person keeps the id of their character in `profiles.avatar_character`, and an
invited person the one that the organizer gave them in
`memberships.avatar_character` (both null for the color and the initial only).
The database does not check the id, so a new character needs no migration: add
its id and name to `shared/src/avatars.ts` and its image to the store. The API
checks the id on every write and answers null for a stored id that it does not
know. An avatar whose image does not load (no storage, or no file for the id)
shows the initial of the person on their color.

Vercel Web Analytics counts page views on Vercel only: the deploy job builds the
pages with `VITE_VERCEL_ANALYTICS=1`, and Web Analytics must be on in the project
settings. Each event keeps the path of the page and drops the query and the hash
(an invite link carries its token in the query). A build without the setting has
no analytics script.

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

A fourth transport, `outbox`, is for the browser journey only: each mail goes
into the table `outbox` instead of a mailbox, so that the journey can read it.
In production `readEnv` refuses it, with one exception: an `APP_URL` on a
loopback host (`localhost`, `127.0.0.1`, `[::1]`), where the journey starts the
app. A real deployment cannot use it, because its links and its sign-in would
point at the loopback origin and work for nobody.

### Vercel

One Vercel project, the production project, with the framework `services`. It
holds the domain of the app and the production environment below. It has no
Git connection: the CI builds and deploys it (see "The browser journey and the
deploy from CI"). `vercel.json` at the root holds the model:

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

#### The Node version

The `api` service builds from `api/`, so `engines.node` in `api/package.json`
(`24.x`) chooses the runtime of the function. It wins over the project setting
Node.js Version, which applies only when `engines` is missing; when the two
differ, the build prints a warning. Vercel offers majors only (26.x, 24.x,
22.x) and runs the latest of the major. `engines.node` in the root
`package.json` and `mise.toml` pin the exact version (`24.22.3`) for CI and
development. The build step of the deploy job prints the runtime of the
function and stops when it is not the major of the root `package.json`. To move
to a new major, change all three pins together, and set the project setting to
the same major so that the warning stays away.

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

Each push to `v2` deploys production from the CI, after the checks and the
browser journey pass on the merged tree. A change reaches `v2` only through a
pull request with a green journey (see below).

**Rollback.** Promote the previous production deployment: Vercel → the
production project → Deployments → the last good production deployment →
Promote (or `vercel promote <deployment-url> --scope <team>`).
The domain moves at once; nothing is built. Then revert the bad change on `v2`
with a pull request, so that the next push does not bring it back. The deploy
of the CI promotes each new deployment itself, so the push of the revert moves
production again.

### Neon

One project, PostgreSQL 18. Its default branch holds the production data, in
the database `neondb` with the role `neondb_owner` that Neon creates with the
project. Keep both connection strings of the branch in a password manager: the
pooled one (`-pooler` in the host) for the API, the direct one for the
migrations (see "The connection string of Neon").

### GitHub

The secrets of production live in the GitHub environment `production`, whose
deployment branch policy allows only `v2`; the jobs `production-migrations`
and `deploy` use it (`gh secret set <name> --env production`).

| Secret                    | Value                                                                  |
| ------------------------- | ---------------------------------------------------------------------- |
| `PRODUCTION_DATABASE_URL` | the **direct** (unpooled) connection string of Neon.                   |
| `VERCEL_TOKEN`            | a Vercel token of an account in the team.                              |
| `VERCEL_ORG_ID`           | the `orgId` of `.vercel/project.json` (after `vercel link`): the team. |
| `VERCEL_PROJECT_ID`       | the `projectId` of the same file: the production project.              |

The job `production-migrations` in the CI applies the migrations to the
production database on each push to `v2`; without its secret it fails, so that
nothing deploys against an old schema. The job `deploy` needs the three Vercel
secrets.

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
5. **The GitHub environment.** Create the environment `production` with a
   deployment branch policy for `v2` only, and set its four secrets (the table
   in "GitHub" above). From then on a push to `v2` migrates and deploys
   production. Do not connect the project to Git: each push would then deploy a
   second time, without the checks.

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

## The plans and their limits

The app fits the free plans of both: Vercel Hobby and Neon Free. Neither is a
trial; both are free with no end date. This deployment runs on Neon Free and
on Vercel Pro (since 2026-12-05, after a day of many merges reached the Hobby
limit of 100 deployments). The app uses nothing that only Pro has. What the
free plans limit:

- **Vercel Hobby.** One function size (2 GB RAM, 1 vCPU), a maximum duration
  of 300 seconds per request, an uncompressed bundle limit of 250 MB per
  function. The API is a small function and holds no connection, so it fits.
  At most 100 deployments a day per team. A Git connection makes one for each
  branch push, even a build that an ignored build step cancels; the CI makes
  one for each merge into `v2`, and one more for each re-run. Pro raises the
  limits and bills each month.
- **Neon (Free).** 100 CU-hours of compute per project each month; the compute
  suspends after 5 minutes without requests (the first request after a pause is
  slower); 1 GB of storage per project; 10 branches per project; 5 GB of
  egress per month. When the compute hours run out, the database suspends until
  the next month. The data is never deleted.

On the free plans there is nothing to pay and no credit to watch on Vercel. On
Pro, check Usage in the team settings of Vercel now and then. The one number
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

## The browser journey and the deploy from CI

The workflow `.github/workflows/ci.yml` runs on every pull request and on each
push to `v2`. A push to another branch runs nothing: each required check below
must be the only check of its name on the head commit of a pull request.

- **The journey.** The job `Journey in a real browser` runs one journey in
  Chromium (`e2e/journey.ts`) against the app in that same job: a PostgreSQL
  service, `just build`, and the API in production mode on
  `http://localhost:3002`, which also serves the web app (`webServer` in
  `e2e/playwright.config.ts`). The API migrates the database on start and keeps
  its mail in the table `outbox`, where the journey reads the links. It needs
  no deployment and no secret.
- **Branch protection on `v2`.** The required status checks
  `Lint, type check, test, build`, `Tests and migrations on a PostgreSQL server`,
  and `Journey in a real browser` of GitHub Actions, `strict` (a pull request
  must be up to date with `v2`, so the journey ran on the tree that the merge
  deploys), and `enforce_admins` on (an admin merge waits for them too).
- **The deploy.** On a push to `v2`, when the checks, the tests on PostgreSQL,
  and the journey pass on the merged tree, the job `production-migrations`
  migrates the production database. Then the job `deploy` runs
  `vercel pull --environment=production`, `vercel build --prod`, and
  `vercel deploy --prebuilt --prod --skip-domain` (with the commit in the
  deployment's meta field `githubCommitSha`). It checks that `/api/health` of
  the new deployment answers `ok` and that `/` answers the `index.html` of the
  web app (up to 5 tries each, 5 seconds apart; a failed try prints the HTTP
  status and the start of the body), then checks that the commit is still the tip of `v2`, and only then
  promotes the deployment to production (`vercel promote`). That is one
  deployment for each merge. The runs on `v2` wait for each other, so the
  newest commit deploys last, and a re-run of an older run never moves
  production back.
- **Migrations work with the previous release.** Production is migrated before
  the new code is promoted, so the code of the previous release serves the new
  schema for a few minutes, and for longer when the deploy fails. A migration
  may only add: a new table, a nullable column, a column with a default. A
  drop, a rename, or a `NOT NULL` without a default takes two releases: first
  the code stops using the old shape, then a later migration changes it.
- **Two details of the deploy.** `vercel pull` cannot read sensitive variables
  and writes the placeholder `[SENSITIVE]` for each one; the build step sets
  `NODE_ENV=production` itself, or the web app would be built in development
  mode. `vercel curl` reaches the address of the new deployment through
  Deployment Protection with the Protection Bypass for Automation of the
  project, and creates one when the project has none.

Run the journey on your own computer against any PostgreSQL that holds nothing
of value (the API migrates it), for example:

```sh
docker run --rm -d --name journey-db -p 5432:5432 -e POSTGRES_PASSWORD=journey postgres:19
JOURNEY_DATABASE_URL=postgres://postgres:journey@localhost:5432/postgres mise exec -- just journey
docker stop journey-db
```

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
