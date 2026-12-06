# Install Secret Santa

This file is for an AI agent that installs Secret Santa for a person. It holds every step, so
you need no other source. A person can follow it by hand too. To change the code, read
[AGENTS.md](AGENTS.md) instead.

## Rules for the agent

- Do each step yourself. Steps marked **Person** are the only ones the person must do.
- Never ask the person to type a password, an app password or a secret into the chat. The
  wizard (`scripts/setup-wizard.sh`) takes them in the person's own terminal and writes them to
  a file that git ignores.
- Never print the content of `.env` or `.env.vercel`. To see which settings a file holds, list
  the names only: `cut -d= -f1 .env`.
- Run each check. When a check fails, stop and use [Troubleshooting](#troubleshooting).
- Ask one question at a time, in plain words. The person may not be technical.

## 1. Ask the person where it runs

Explain the two choices and ask which one they want.

|                  | A. At home                                         | B. On free plans                                 |
| ---------------- | -------------------------------------------------- | ------------------------------------------------ |
| Runs on          | A computer in the house that stays on, with Docker | Vercel (the app) and Neon (the database)         |
| Who can open it  | Phones and computers on the home network           | Anybody with the address, from anywhere          |
| Cost             | Nothing                                            | Nothing: both plans are free and need no card    |
| The person needs | Docker, a mail account                             | A Vercel account, a Neon account, a mail account |
| The data lives   | On that computer                                   | In the person's own Neon account                 |

Recommend B when the family lives in more than one house. Recommend A when everybody is on the
same Wi-Fi, or when the person wants the data to stay in the house. Path A does not make the app
reachable from the internet.

Both paths need a mail account, because people sign in with a link by email. Gmail with an app
password is the simplest. Any SMTP provider works, and so does Microsoft 365 (Graph).

## 2. Get the code

```sh
git clone https://github.com/seanGSISG/secret-santa.git
cd secret-santa
```

Every command below runs in this folder.

## 3. The wizard

The wizard is an interactive script for the steps that only the person can do. You cannot run
it yourself: it needs a keyboard, it opens web pages, and it hides what the person types.

Ask the person to open **their own terminal window** in the folder of the clone (give them the
full path) and to run the command of their path. Do not run it through your own shell tool. On
Windows the terminal is WSL or Git Bash.

```sh
bash scripts/setup-wizard.sh home   # path A
bash scripts/setup-wizard.sh free   # path B
```

| The wizard does                                                              | A      | B             |
| ---------------------------------------------------------------------------- | ------ | ------------- |
| Checks Docker and helps to install or start it                               | yes    |               |
| Opens the sign-up pages of Vercel and Neon and signs the two CLIs in         |        | yes           |
| Asks for the address of the app                                              | yes    | yes           |
| Walks through the Gmail app password, or asks for the SMTP or Graph settings | yes    | yes           |
| Makes `BETTER_AUTH_SECRET`                                                   | yes    | yes           |
| Writes the answers to                                                        | `.env` | `.env.vercel` |

The person can stop the wizard with Ctrl-C and run it again: it keeps the saved answers. When
the person says the wizard is done, continue with path A or path B.

## Path A: at home with Docker Compose

### A1. Before the wizard

Port 3001 must be free: `docker ps` and `ss -ltn | grep :3001` (on a Mac `lsof -i :3001`) show
nothing on it. If another program holds it, see [Troubleshooting](#troubleshooting).

### A2. Person: the wizard

The person runs `bash scripts/setup-wizard.sh home` (see [The wizard](#3-the-wizard)).

Without the wizard: `cp .env.example .env`, then fill in `.env` by hand with the values of
[The settings](#the-settings).

### A3. Check the settings

```sh
cut -d= -f1 .env
```

The list must hold `APP_URL`, `BETTER_AUTH_SECRET`, `MAIL_TRANSPORT`, `MAIL_FROM`, and the
settings of the transport (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, or the three
`AZURE_EMAIL_*` settings).

### A4. Start it

```sh
docker compose up --build -d
```

The first build takes a few minutes. Compose starts two containers: `db` (PostgreSQL, its data
in the volume `db-data`) and `app` (the API and the web pages on port 3001). The app applies the
database migrations each time it starts.

### A5. Check it

```sh
docker compose ps
docker compose exec app wget -qO- http://localhost:3001/api/health
```

Both containers are `Up`, and the second command prints `{"status":"ok","database":"ok"}`. Then
read `APP_URL` (`grep ^APP_URL= .env`; this one value is not a secret) and check that address
from the computer itself: `curl -s <APP_URL>/api/health` prints the same line.

### A6. Phones on the home network

The phones open the same `APP_URL`, for example `http://192.168.1.20:3001`. They must be on the
same Wi-Fi as the computer, not on a guest network. If a phone cannot open the page, the
firewall of the computer blocks port 3001:

- Linux with ufw: `sudo ufw allow 3001/tcp`. With firewalld:
  `sudo firewall-cmd --add-port=3001/tcp --permanent && sudo firewall-cmd --reload`.
- Windows and macOS ask the first time; the person must allow Docker on private networks.

Tell the person to give the computer a fixed address in the router (a DHCP reservation). When
the address changes, change `APP_URL` in `.env` and run `docker compose up -d`.

### A7. Person: the first sign-in

Go to [The first sign-in](#the-first-sign-in).

### A8. Keep it running

- After a restart of the computer, Docker starts the app again by itself. On Windows and macOS,
  Docker Desktop must start at sign-in (Settings → General); on Linux, `sudo systemctl enable docker`.
- Update: `git pull && docker compose up --build -d`.
- Backup: `docker compose exec -T db pg_dump -U secret_santa secret_santa > backup.sql`. The
  file holds the data of the family; keep it outside the folder of the clone.
- Stop: `docker compose down`. With `-v` the data is deleted too.

## Path B: free plans (Vercel and Neon)

In this path, put `mise exec --` before each command (`mise exec -- bun install`), unless mise
is active in the shell.

### B1. Tools

You need git and [mise](https://mise.jdx.dev). If `mise --version` fails, ask the person if you
may install it, then run `curl https://mise.run | sh`. Then:

```sh
mise trust
mise install
bun install --frozen-lockfile
npm install -g vercel neonctl
```

`mise install` gives Bun and Node at the versions of `mise.toml`.

### B2. Person: the wizard

The person runs `bash scripts/setup-wizard.sh free` (see [The wizard](#3-the-wizard)). It ends
with a list of what did not work, if anything.

Then check the two sign-ins: `vercel whoami` and `neonctl me` each print the account. If one
fails, ask the person to run `vercel login` or `neonctl auth` in their terminal. As a second
choice, the person makes a token (Vercel: Account Settings → Tokens; Neon: Account settings →
API keys) and puts it in the environment of your shell as `VERCEL_TOKEN` or `NEON_API_KEY`.

### B3. The database

```sh
neonctl orgs list
neonctl projects create --name secret-santa --region-id aws-us-east-1 \
  --org-id <org id> --no-secrets --output json
```

Keep `project.id` from the answer (it looks like `odd-field-12345678`). `aws-us-east-1` is next
to the default region of Vercel; `neonctl projects create --help` lists the other regions.

### B4. The migrations

The API does not change the database on Vercel. Apply the migrations with the **direct**
connection string (no `--pooled`):

```sh
DATABASE_URL="$(neonctl connection-string --project-id <neon project id>)" bun run migrate:server
```

The command ends with exit code 0. Run it again after each update of the code; a second run
changes nothing.

### B5. The Vercel project

Pick a project name. It becomes the address `https://<name>.vercel.app`, so it must be free on
Vercel: `secret-santa` is taken; try `<family>-secret-santa`.

```sh
vercel project create <name>
vercel link --yes --project <name>
git checkout -- .gitignore
```

`vercel link` adds a line to `.gitignore` that the repository does not need; the last command
takes it out. The file `vercel.json` of the repository holds the whole model (two services:
`web` and `api`), so the project needs no setting in the dashboard. If the CLI asks for a scope,
add `--scope <team>` to each `vercel` command.

### B6. The settings on Vercel

This block reads the answers of the wizard, adds the settings that you know, and sends each one
to the project as a sensitive variable. It prints no value. Put in the two names first.

```sh
bash <<'EOF'
set -euo pipefail
NEON_PROJECT_ID=<neon project id>
VERCEL_PROJECT_NAME=<name>
set -a; . ./.env.vercel; set +a
export NODE_ENV=production DB_DRIVER=neon-http CLIENT_IP_HEADER=x-forwarded-for
export APP_URL="${APP_URL:-https://$VERCEL_PROJECT_NAME.vercel.app}"
DATABASE_URL="$(neonctl connection-string --pooled --project-id "$NEON_PROJECT_ID")"
export DATABASE_URL
for name in NODE_ENV APP_URL BETTER_AUTH_SECRET DB_DRIVER DATABASE_URL CLIENT_IP_HEADER \
  MAIL_TRANSPORT MAIL_FROM SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS \
  AZURE_EMAIL_TENANT_ID AZURE_EMAIL_CLIENT_ID AZURE_EMAIL_CLIENT_SECRET; do
  [ -n "${!name:-}" ] || continue
  printf '%s' "${!name}" | vercel env add "$name" --environment production --force \
    >/dev/null 2>&1 || { echo "FAILED at $name"; exit 1; }
  echo "set $name"
done
EOF
```

The API on Vercel uses the **pooled** connection string. `vercel env ls production` lists the
names: the six of the first row, `MAIL_TRANSPORT`, `MAIL_FROM`, and the settings of the
transport.

### B7. Deploy

```sh
vercel deploy --prod --yes
```

The answer is JSON. `deployment.productionUrl` is the address of the app. If it is not the
`APP_URL` that you set (the name was taken, so Vercel changed it), set `APP_URL` again and
deploy again:

```sh
printf '%s' '<productionUrl>' | vercel env add APP_URL --environment production --force
vercel deploy --prod --yes
```

### B8. Check it

```sh
curl -s <APP_URL>/api/health
```

It prints `{"status":"ok","database":"ok"}`. Only the production address answers; the address
of a single deployment (`<name>-<hash>-….vercel.app`) asks for a Vercel sign-in.

### B9. Person: the first sign-in

Go to [The first sign-in](#the-first-sign-in).

### B10. A domain of the person (optional)

Do this when the wizard saved an `APP_URL` with the person's own domain (it is then in
`.env.vercel`), or later.

```sh
vercel domains add santa.example.com <name>
vercel domains inspect santa.example.com
```

The commands print the DNS record that the domain needs. **Person:** make that record at the DNS
provider of the domain. On Cloudflare the record must be "DNS only", not proxied. Wait until
`vercel domains inspect` reports the domain as configured. Then set `APP_URL` to
`https://santa.example.com` with the two commands of B7, and check B8 on the new address.

### B11. Keep it running

- Update: `git pull`, `bun install --frozen-lockfile`, the migrations (B4), then
  `vercel deploy --prod --yes`.
- Deploy on each push (optional): the person forks the repository on GitHub and you clone the
  fork. `vercel git connect` then links the project to the fork. For the migrations, set the
  GitHub secret `PRODUCTION_DATABASE_URL` of the fork to the direct connection string
  (`gh secret set PRODUCTION_DATABASE_URL`): the CI of the repository applies the migrations on
  each push to the branch `v2`.
- The free plan of Neon stops the database after 5 minutes without a request. The next request
  wakes it and takes a second or two longer.
- Backup: `pg_dump "$(neonctl connection-string --project-id <neon project id>)" -f backup.sql`.

## The first sign-in

**Person:**

1. Open the address of the app (`APP_URL`) in a browser. Always use this exact address. If you
   start at another address (for example `localhost`), the link in the mail opens the app at
   `APP_URL`, and you are signed in there, not at the other address.
2. Type your email address and select **Send sign-in link**. A mail "Sign in to Secret Santa"
   arrives. Open its link on the device that you want to sign in. A link works once, for 15
   minutes.
3. Fill in your name and at least one hint for your Santa, then select **Save and join**.
4. On **Today**, select **Create an exchange**. Fill in the name, the budget and the date of
   the party, then select **Create exchange**.
5. Under **Invite by email**, type the addresses of the family and select **Send invites**.
   Each person gets a mail with a link; its subject is "You are invited to" and the name of
   the exchange. They open the link, ask for a sign-in link with the same address, fill in the
   profile, and select **Save and join**.
6. When everybody has accepted, run the draw: **Organize**, step **Draw**. On a phone, Organize
   is in the account menu.

Whoever signs in can make an exchange of their own. Nobody sees an exchange that they are not
invited to.

If no mail arrives in two minutes, look in the spam folder, then see
[Troubleshooting](#troubleshooting).

## The settings

| Setting                                                                       | Value                                                                                                 |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `APP_URL`                                                                     | The public address: an origin only, no `/` at the end. A: `http://<address>:3001`.                    |
| `BETTER_AUTH_SECRET`                                                          | At least 32 random characters: `openssl rand -base64 48`. A change signs everybody out.               |
| `MAIL_TRANSPORT`                                                              | `smtp` or `graph`.                                                                                    |
| `MAIL_FROM`                                                                   | The address that the mail comes from. For Gmail, the Gmail address.                                   |
| `SMTP_HOST`                                                                   | `smtp` only. For Gmail `smtp.gmail.com`.                                                              |
| `SMTP_PORT`                                                                   | `smtp` only. `587` (STARTTLS, the default) or `465` (TLS). Mail never goes unencrypted.               |
| `SMTP_USER`                                                                   | `smtp` only. The sign-in name. For Gmail, the Gmail address.                                          |
| `SMTP_PASS`                                                                   | `smtp` only. For Gmail, an app password (needs 2-Step Verification), not the password of the account. |
| `AZURE_EMAIL_TENANT_ID`, `AZURE_EMAIL_CLIENT_ID`, `AZURE_EMAIL_CLIENT_SECRET` | `graph` only. An Entra app registration with the application permission `Mail.Send`.                  |
| `NODE_ENV`                                                                    | B only: `production`. In A the Docker image sets it.                                                  |
| `DB_DRIVER`                                                                   | B only: `neon-http`. In A the Compose file sets `postgres`.                                           |
| `DATABASE_URL`                                                                | B only: the pooled connection string of Neon. In A the Compose file sets it.                          |
| `CLIENT_IP_HEADER`                                                            | B only: `x-forwarded-for`. In A leave it out.                                                         |

In `.env`, put a value that holds a `$`, a `#` or a space in single quotes (`'…'`). The wizard
does this for every value. In path A it does not accept a value that holds a `'`.

## Troubleshooting

| What you see                                                                                                                        | Cause and fix                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The `app` container restarts, or the page does not load. `docker compose logs app` shows `The environment of the API is not valid.` | The next line of the log names the setting. Fix it in `.env`, then `docker compose up -d`.                                                                                                                                                                                                                     |
| `docker compose up` says the port 3001 is in use                                                                                    | Stop the other program. Or change the port in `docker-compose.yml` from `"3001:3001"` to, for example, `"8080:3001"`, and set `APP_URL` to the address with `:8080`.                                                                                                                                           |
| The sign-in page says `The API could not process the request.`                                                                      | The mail did not go out. Read the log (`docker compose logs app`, or `vercel logs --deployment <address> --since 10m`). `EAUTH, 535` means that the mail server refused the sign-in: the app password is wrong, or 2-Step Verification is off. The person runs the wizard again; then repeat A4, or B6 and B7. |
| The log shows `The SMTP server did not accept the mail` with `ESOCKET`, `ETIMEDOUT` or `ECONNECTION`                                | `SMTP_HOST` or `SMTP_PORT` is wrong, or the network blocks the port. Try `587`, then `465`.                                                                                                                                                                                                                    |
| The first tab still shows the sign-in page after the link opened                                                                    | That tab is at another address than `APP_URL` (for example `localhost`). The link signs the person in at `APP_URL` only. Use the tab that the link opened.                                                                                                                                                     |
| The page says `This link does not work`                                                                                             | The link is old or used: a link works once, for 15 minutes. Select **Send a new link**.                                                                                                                                                                                                                        |
| A phone cannot open the page (A)                                                                                                    | See A6: the firewall, a guest Wi-Fi, or a new address of the computer.                                                                                                                                                                                                                                         |
| `/api/health` answers `{"status":"error","database":"unreachable"}`                                                                 | A: `docker compose ps` must show `db` as healthy; `docker compose up -d`. B: `DATABASE_URL` on Vercel is wrong; repeat B6 and B7.                                                                                                                                                                              |
| B: `/api/health` is fine, but a page shows an error and the log names a table that does not exist                                   | The migrations did not run. Do B4.                                                                                                                                                                                                                                                                             |
| B: `/api/health` answers 500 and the log shows `The environment of the API is not valid.`                                           | A setting is missing on Vercel. The log names it. Repeat B6 and B7.                                                                                                                                                                                                                                            |
| B: the address shows a Vercel sign-in page                                                                                          | That is the address of one deployment. Use the production address (B7).                                                                                                                                                                                                                                        |
| The wizard stops at once                                                                                                            | It ran without a keyboard. The person must run it in a terminal window of their own.                                                                                                                                                                                                                           |
