# Install Secret Santa

This file is for an AI agent that installs Secret Santa for a person. It holds every step, so
you need no other source. A person can follow it by hand too. To change the code, read
[AGENTS.md](AGENTS.md) instead.

## Rules for the agent

- Do each step yourself, the setup wizard included. Steps marked **Person** are the only ones
  the person must do.
- Never ask the person to type a password, an app password or a secret into the chat. The wizard
  opens a private file on the person's computer, and the person pastes the password there.
- Never read, `cat`, `grep` or print `.env` or `.env.vercel`, and do not open them with a file
  tool. To see the state of the settings, run `bash scripts/setup-wizard.sh check home` (or
  `check free`): it prints `set`, `missing` or `invalid` for each setting, and never a value.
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

Every command below runs in this folder: `~/secret-santa` on macOS and Linux,
`%USERPROFILE%\secret-santa` on Windows. On Windows, git comes with
[Git for Windows](https://git-scm.com/download/win); it also brings Git Bash, which runs the
wizard.

## 3. The wizard

`scripts/setup-wizard.sh` is one bash script for macOS, Linux and Windows. You run it, with no
keyboard: each answer that is not a secret is a flag. How to call it:

| System               | Call                                                               |
| -------------------- | ------------------------------------------------------------------ |
| macOS, Linux, WSL    | `bash scripts/setup-wizard.sh …`                                   |
| Windows (PowerShell) | `& "$env:ProgramFiles\Git\bin\bash.exe" scripts/setup-wizard.sh …` |

In PowerShell, `bash` alone can start WSL, which is another Linux computer with its own files
and its own Docker. `bash -c "uname -s"` tells them apart: `Linux` is WSL, `MINGW64_NT…` is Git
Bash. Use WSL only when the clone and Docker are inside WSL.

What the wizard does:

1. It checks the tools of the path (Docker; or `vercel` and `neonctl`, which it installs and
   signs in) and stops with a message when the person must fix something.
2. It writes the answers of your flags to the settings file: `.env` for path A, `.env.vercel`
   for path B. Git ignores both files, and only the person can read them.
3. It makes `BETTER_AUTH_SECRET` itself and never prints it.
4. For the password of the mail, it leaves an empty line in the settings file and opens the
   file in the text editor of the person (and, for Gmail, the page that makes an app password).
   It then waits until the person has pasted the password and saved the file. It checks the
   form of the password without printing it.

The wizard waits up to 15 minutes for the person (`--timeout <seconds>` changes that). Run it
in the background, or with a timeout of 16 minutes, and read its output while it waits. Give
each line that starts with `TELL THE PERSON:` to the person. If your tool stops the wizard
early, run the same command again: it keeps what is saved and waits again.

Ask the person these questions first, one at a time. None of the answers is a secret.

| Question                                               | Flags                                                                                                 |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Which mail account sends the mail? Gmail:              | `--mail gmail --mail-user <the Gmail address>`                                                        |
| Another provider (SMTP):                               | `--mail smtp --smtp-host <server> [--smtp-port 587] --mail-user <sign-in name> --mail-from <address>` |
| Microsoft 365 (Graph):                                 | `--mail graph --graph-tenant <id> --graph-client <id> --mail-from <address>`                          |
| Path A: another address than the one the wizard finds? | `--address http://<address>:3001`                                                                     |
| Path B: a domain of your own?                          | `--domain santa.example.com`                                                                          |
| Only you can start an exchange? [Y/n]                  | Yes (the default): `--organizers <the address you sign in with>`. Several: commas, no spaces.         |

| Exit code | Meaning                                                                             |
| --------- | ----------------------------------------------------------------------------------- |
| 0         | Done. The last lines say what comes next.                                           |
| 1         | A setting is still missing or not valid. The lines above the message say which one. |
| 2         | A flag is wrong. The message says which one.                                        |
| 3         | A tool is missing or a sign-in did not finish. The message says what to do.         |
| 4         | The person did not fill the file in time. Run the same command again.               |

A second run needs no flags. To change one answer, run the wizard again with that flag only. To
change the password of the mail, the person opens the settings file, replaces the value on the
line of the password, and saves; then run `check`.

## Path A: at home with Docker Compose

### A1. Before the wizard

Port 3001 must be free: `docker ps` and `ss -ltn | grep :3001` (on a Mac `lsof -i :3001`) show
nothing on it. If another program holds it, see [Troubleshooting](#troubleshooting).

### A2. The wizard

Run it with the answers of the person, for example:

```sh
bash scripts/setup-wizard.sh home --mail gmail --mail-user nora@example.com
```

It checks Docker first. With exit code 3, give the message to the person: Docker Desktop on
Windows and macOS is theirs to install and start (**Person**); on Linux you can install Docker
Engine if the person agrees. Without `--address`, the wizard uses the address of the computer on
the home network and prints it: `The app will be at http://192.168.1.20:3001`. Keep that
address: it is `APP_URL`.

**Person:** paste the password of the mail into the file that opens, and save it.

By hand, without the wizard: `cp .env.example .env`, then fill in `.env` with the values of
[The settings](#the-settings).

### A3. Check the settings

```sh
bash scripts/setup-wizard.sh check home
```

Every line ends with `set`.

### A4. Start it

```sh
docker compose pull
docker compose up -d
```

The first command downloads the image of the app (`ghcr.io/seangsisg/secret-santa`, for amd64
and arm64), which the CI builds from `v2`. If the person changed the code, build it from the
clone instead: `docker compose up --build -d`; the first build takes a few minutes.

Compose starts two containers: `db` (PostgreSQL, its data in the volume `db-data`) and `app`
(the API and the web pages on port 3001). The app applies the database migrations each time it
starts.

### A5. Check it

```sh
docker compose ps
curl -s http://localhost:3001/api/health
```

Both containers are `Up` (the app `healthy` after a few seconds), and the second command prints
`{"status":"ok","database":"ok"}`. The app container has no shell and no tools, so the check
runs from the computer itself. Then check the address that the wizard printed:
`curl -s <APP_URL>/api/health` prints the same line. In PowerShell, type `curl.exe` for `curl`;
the `docker` commands are the same.

### A6. Phones on the home network

The phones open the same `APP_URL`, for example `http://192.168.1.20:3001`. They must be on the
same Wi-Fi as the computer, not on a guest network. If a phone cannot open the page, the
firewall of the computer blocks port 3001:

- Linux with ufw: `sudo ufw allow 3001/tcp`. With firewalld:
  `sudo firewall-cmd --add-port=3001/tcp --permanent && sudo firewall-cmd --reload`.
- Windows and macOS ask the first time; the person must allow Docker on private networks.

Tell the person to give the computer a fixed address in the router (a DHCP reservation). When
the address changes, run `bash scripts/setup-wizard.sh home --address http://<new address>:3001`
and then `docker compose up -d`.

### A7. Person: the first sign-in

Go to [The first sign-in](#the-first-sign-in).

### A8. Keep it running

- After a restart of the computer, Docker starts the app again by itself. On Windows and macOS,
  Docker Desktop must start at sign-in (Settings → General); on Linux, `sudo systemctl enable docker`.
- Update: `git pull && docker compose pull && docker compose up -d` (with changed code:
  `git pull && docker compose up --build -d`).
- Backup: `docker compose exec -T db pg_dump -U secret_santa secret_santa > backup.sql`. The
  file holds the data of the family; keep it outside the folder of the clone.
- Stop: `docker compose down`. With `-v` the data is deleted too.

## Path B: free plans (Vercel and Neon)

The commands of this path are for a POSIX shell (bash or zsh). On Windows, use Git Bash or WSL
for them. Put `mise exec --` before each command (`mise exec -- bun install`), unless mise is
active in the shell.

### B1. Tools

You need git and [mise](https://mise.jdx.dev). If `mise --version` fails, ask the person if you
may install it, then run `curl https://mise.run | sh`. Then:

```sh
mise trust
mise install
bun install --frozen-lockfile
```

`mise install` gives Bun and Node at the versions of `mise.toml`.

### B2. The wizard

Tell the person that two sign-in pages will open, and that both accounts are free and need no
card: Vercel (<https://vercel.com/signup>) and Neon (<https://console.neon.tech/signup>). Then
run the wizard with the answers of the person, for example:

```sh
bash scripts/setup-wizard.sh free --mail gmail --mail-user nora@example.com
```

It installs the `vercel` and `neonctl` tools if they are missing (`npm install -g`), runs
`vercel login` and `neonctl auth` when the computer is not signed in, and writes `.env.vercel`.

**Person:** sign in on the two pages that open (or make the accounts), then paste the password
of the mail into the file that opens, and save it.

If a sign-in cannot finish in the browser, the person makes a token instead (Vercel: Account
Settings → Tokens; Neon: Account settings → API keys) and puts it in the environment of your
shell as `VERCEL_TOKEN` or `NEON_API_KEY`. Then run the wizard again.

Check: `bash scripts/setup-wizard.sh check free`. Every line starts its answer with `set`.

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

```sh
bash scripts/setup-wizard.sh push --neon-project <neon project id> --vercel-project <name>
```

The wizard sends each setting of `.env.vercel` to the Vercel project as a sensitive variable,
through a pipe, and adds the ones that it knows: `NODE_ENV=production`, `DB_DRIVER=neon-http`,
`CLIENT_IP_HEADER=x-forwarded-for`, the **pooled** connection string of Neon as `DATABASE_URL`,
and `APP_URL` (the domain of the person, or `https://<name>.vercel.app`). It prints one line
`sent <NAME>` for each, and no value. `vercel env ls production` lists the names.

### B7. Deploy

```sh
vercel deploy --prod --yes
```

The answer is JSON. `deployment.productionUrl` is the address of the app. If it is not the
`APP_URL` that the wizard sent (the name was taken, so Vercel changed it), send the right one
and deploy again:

```sh
bash scripts/setup-wizard.sh push --neon-project <neon project id> --vercel-project <name> \
  --address <productionUrl>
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

Do this when the person has a domain of their own (the flag `--domain` of the wizard), or later.

```sh
vercel domains add santa.example.com <name>
vercel domains inspect santa.example.com
```

The commands print the DNS record that the domain needs. **Person:** make that record at the DNS
provider of the domain. On Cloudflare the record must be "DNS only", not proxied. Wait until
`vercel domains inspect` reports the domain as configured. Then run the `push` command of B7
with `--address https://santa.example.com`, deploy again, and check B8 on the new address.

### B11. Keep it running

- Update: `git pull`, `bun install --frozen-lockfile`, the migrations (B4), then
  `vercel deploy --prod --yes`.
- Deploy on each push (optional): the person forks the repository on GitHub, turns on Actions in
  the fork, and you clone the fork. Set four secrets of the environment `production` of the fork
  with `gh secret set <name> --env production`:
  `PRODUCTION_DATABASE_URL` (the direct connection string), `VERCEL_TOKEN` (a token of the
  Vercel account), and `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` (the `orgId` and `projectId` of
  `.vercel/project.json`). Each push to the branch `v2` then runs the checks and the browser
  journey, applies the migrations, and deploys production. Do not connect the Vercel project to
  Git: each push would then deploy a second time, without the checks.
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
6. Everyone you invited is in the draw, joined or not. For a person who has not joined yet,
   select their row under **People** and give them a name and an avatar for the draw; they see
   their match when they join. Then run the draw: open **Organize**, select **Open the draw**,
   then **Draw names**. You see a preview of the draw, and nothing is saved or sent yet: pin
   the pairs that you want to keep, select **Draw again** for the others, and select **Use
   this draw** when you like it. Your own Santa stays covered unless you tap the row. On a
   phone, Organize is in the account menu.

With `ORGANIZER_EMAILS` set (the wizard flag `--organizers`), the site is invite-only: only those
addresses can make an exchange or send invites, and only they, the invited people and the members
of an exchange get a sign-in link. Any other address gets the same answer on the page, but no mail. Without it,
whoever signs in can make an exchange of their own. Nobody sees an exchange that they are not
invited to.

If no mail arrives in two minutes, look in the spam folder, then see
[Troubleshooting](#troubleshooting).

The mails show pictures. A mail program loads them from the address of the app
(`APP_URL/mail/...`). With path A the internet cannot reach the app, so a mail program that
loads pictures through its own servers (Gmail does) shows a short text in place of each picture.
The mail and its button work the same.

## The settings

| Setting                                                                       | Value                                                                                                  |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `APP_URL`                                                                     | The public address: an origin only, no `/` at the end. A: `http://<address>:3001`.                     |
| `BETTER_AUTH_SECRET`                                                          | At least 32 random characters: `openssl rand -base64 48`. A change signs everybody out.                |
| `MAIL_TRANSPORT`                                                              | `smtp` or `graph`.                                                                                     |
| `MAIL_FROM`                                                                   | The address that the mail comes from. For Gmail, the Gmail address.                                    |
| `SMTP_HOST`                                                                   | `smtp` only. For Gmail `smtp.gmail.com`.                                                               |
| `SMTP_PORT`                                                                   | `smtp` only. `587` (STARTTLS, the default) or `465` (TLS). Mail never goes unencrypted.                |
| `SMTP_USER`                                                                   | `smtp` only. The sign-in name. For Gmail, the Gmail address.                                           |
| `SMTP_PASS`                                                                   | `smtp` only. For Gmail, an app password (needs 2-Step Verification), not the password of the account.  |
| `AZURE_EMAIL_TENANT_ID`, `AZURE_EMAIL_CLIENT_ID`, `AZURE_EMAIL_CLIENT_SECRET` | `graph` only. An Entra app registration with the application permission `Mail.Send`.                   |
| `NODE_ENV`                                                                    | B only: `production`. In A the Docker image sets it.                                                   |
| `DB_DRIVER`                                                                   | B only: `neon-http`. In A the Compose file sets `postgres`.                                            |
| `DATABASE_URL`                                                                | B only: the pooled connection string of Neon. In A the Compose file sets it.                           |
| `CLIENT_IP_HEADER`                                                            | B only: `x-forwarded-for`. In A leave it out.                                                          |
| `ORGANIZER_EMAILS`                                                            | Optional. The addresses that can create an exchange, separated by commas. Empty: anyone can.           |
| `BLOB_READ_WRITE_TOKEN`                                                       | Optional, B only. The token of a private Vercel Blob store with the avatar images. Empty: colors only. |

The wizard writes each value in single quotes. If you fill in `.env` by hand, put a value that
holds a `$`, a `#` or a space in single quotes (`'…'`).

## Troubleshooting

| What you see                                                                                                                        | Cause and fix                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The `app` container restarts, or the page does not load. `docker compose logs app` shows `The environment of the API is not valid.` | The next line of the log names the setting. Fix it in `.env`, then `docker compose up -d`.                                                                                                                                                                                                                                                                                                  |
| `docker compose up` says the port 3001 is in use                                                                                    | Stop the other program. Or change the port in `docker-compose.yml` from `"3001:3001"` to, for example, `"8080:3001"`, and set `APP_URL` to the address with `:8080`.                                                                                                                                                                                                                        |
| The sign-in page says `The API could not process the request.`                                                                      | The mail did not go out. Read the log (`docker compose logs app`, or `vercel logs --deployment <address> --since 10m`). `EAUTH, 535` means that the mail server refused the sign-in: the app password is wrong, or 2-Step Verification is off. The person opens the settings file, replaces the value on the line of the password, and saves it. Run `check`, then repeat A4, or B6 and B7. |
| The log shows `The SMTP server did not accept the mail` with `ESOCKET`, `ETIMEDOUT` or `ECONNECTION`                                | `SMTP_HOST` or `SMTP_PORT` is wrong, or the network blocks the port. Try `587`, then `465`.                                                                                                                                                                                                                                                                                                 |
| The first tab still shows the sign-in page after the link opened                                                                    | That tab is at another address than `APP_URL` (for example `localhost`). The link signs the person in at `APP_URL` only. Use the tab that the link opened.                                                                                                                                                                                                                                  |
| A person gets no sign-in mail, and the site is invite-only (`ORGANIZER_EMAILS` is set)                                              | Only the addresses of `ORGANIZER_EMAILS`, invited people and members get one. Invite the person first, with the address they type.                                                                                                                                                                                                                                                          |
| The page says `This link does not work`                                                                                             | The link is old or used: a link works once, for 15 minutes. Select **Send a new link**.                                                                                                                                                                                                                                                                                                     |
| A phone cannot open the page (A)                                                                                                    | See A6: the firewall, a guest Wi-Fi, or a new address of the computer.                                                                                                                                                                                                                                                                                                                      |
| `/api/health` answers `{"status":"error","database":"unreachable"}`                                                                 | A: `docker compose ps` must show `db` as healthy; `docker compose up -d`. B: `DATABASE_URL` on Vercel is wrong; repeat B6 and B7.                                                                                                                                                                                                                                                           |
| B: `/api/health` is fine, but a page shows an error and the log names a table that does not exist                                   | The migrations did not run. Do B4.                                                                                                                                                                                                                                                                                                                                                          |
| B: `/api/health` answers 500 and the log shows `The environment of the API is not valid.`                                           | A setting is missing on Vercel. The log names it. Repeat B6 and B7.                                                                                                                                                                                                                                                                                                                         |
| B: the address shows a Vercel sign-in page                                                                                          | That is the address of one deployment. Use the production address (B7).                                                                                                                                                                                                                                                                                                                     |
| The wizard ends with exit code 4                                                                                                    | The person did not paste the password in time. Run the same command again: it keeps what is saved, opens the file again, and waits.                                                                                                                                                                                                                                                         |
| The wizard says that the password is `invalid`                                                                                      | It says why, without the value. A Gmail app password has 16 letters; in path A a password cannot hold a `'`. The person corrects the line in the file and saves it.                                                                                                                                                                                                                         |
| No editor opens for the person                                                                                                      | The wizard prints the place of the file. Give it to the person: they open the file in any text editor, paste the password after the `=` on the last line, and save.                                                                                                                                                                                                                         |
