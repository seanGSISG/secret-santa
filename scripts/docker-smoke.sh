#!/usr/bin/env bash
# Checks the app container of docker-compose.yml after `docker compose up --wait`: its hardening,
# its health, the web app, and a sign-in. The CI job "Docker image on Compose" runs it on a fresh
# database. The settings must have MAIL_TRANSPORT=outbox, so that the sign-in mail lands in the
# `outbox` table, where this script reads its link.
#
# Run it from the root of the repository, against a running stack:
#   docker compose up --build --detach --wait && scripts/docker-smoke.sh
# BASE_URL is the address of the app from this machine (default http://localhost:3001).
set -euo pipefail

base="${BASE_URL:-http://localhost:3001}"

fail() {
  echo "FAIL: $*" >&2
  exit 1
}
pass() { echo "ok: $*"; }

app=$(docker compose ps --quiet app)
[[ -n "$app" ]] || fail "the app container is not running"

# The settings of the container, as Docker applies them.
inspect() { docker inspect --format "$1" "$app"; }
[[ $(inspect '{{.State.Health.Status}}') == healthy ]] || fail "the app is not healthy"
[[ $(inspect '{{.Config.User}}') == 65532:65532 ]] || fail "the app does not run as 65532:65532"
[[ $(inspect '{{.HostConfig.ReadonlyRootfs}}') == true ]] || fail "the root file system is writable"
[[ $(inspect '{{json .HostConfig.CapDrop}}') == '["ALL"]' ]] || fail "not every capability is dropped"
[[ $(inspect '{{json .HostConfig.CapAdd}}') =~ ^(null|\[\])$ ]] || fail "a capability is added"
[[ $(inspect '{{json .HostConfig.SecurityOpt}}') == *no-new-privileges:true* ]] ||
  fail "no-new-privileges is not set"
pass "healthy, user 65532, read-only root file system, no capability, no-new-privileges"

# The image has no shell.
if docker compose exec -T app sh -c true >/dev/null 2>&1; then
  fail "the image has a shell"
fi
pass "no shell"

# Inside the running process: no capability at all, no way to gain a privilege, and no file that
# it can write, neither on the root file system nor in its own code.
docker compose exec -T app /usr/local/bin/bun -e '
  const fs = require("node:fs");
  const status = fs.readFileSync("/proc/self/status", "utf8");
  const field = (name) => status.match(new RegExp(`^${name}:\\s*(\\S+)`, "m"))?.[1];
  const problems = [];
  if (process.getuid() !== 65532) problems.push(`uid ${process.getuid()}`);
  for (const name of ["CapPrm", "CapEff", "CapBnd"]) {
    if (!/^0+$/.test(field(name) ?? "")) problems.push(`${name} ${field(name)}`);
  }
  if (field("NoNewPrivs") !== "1") problems.push("NoNewPrivs is not 1");
  for (const path of ["/app/smoke", "/tmp/smoke", "/app/api/src/index.ts"]) {
    try {
      fs.writeFileSync(path, "x");
      problems.push(`wrote ${path}`);
    } catch {}
  }
  if (problems.length > 0) {
    console.error(problems.join("; "));
    process.exit(1);
  }
' || fail "the process has a privilege or can write a file"
pass "the process has no capability and writes nothing"

# The API and its database answer, and the web app is served.
health=$(curl --silent --show-error --fail "$base/api/health")
[[ $health == '{"status":"ok","database":"ok"}' ]] || fail "health answered: $health"
curl --silent --show-error --fail --output /dev/null "$base/" || fail "the web app is not served"
pass "health and web app"

# A sign-in: ask for a link, read it from the outbox, open it, and read the session. It loads
# the auth library and its mail path, so a module that is missing from the image fails here.
email="smoke-$(date +%s)@example.com"
answer=$(curl --silent --show-error --fail --request POST "$base/api/auth/link" \
  --header 'content-type: application/json' --data "{\"email\":\"$email\"}")
[[ $answer == '{"ok":true}' ]] || fail "the sign-in link answered: $answer"
mail=$(docker compose exec -T db psql --username secret_santa --dbname secret_santa \
  --tuples-only --no-align --command "select text from outbox where \"to\" = '$email'")
path=$(grep --only-matching --max-count 1 '/api/auth/magic-link/verify?[^[:space:]]*' <<<"$mail") ||
  fail "the outbox has no sign-in link for $email"
cookie=$(curl --silent --show-error --output /dev/null --dump-header - "$base$path" |
  sed -n 's/^[Ss]et-[Cc]ookie: \(better-auth\.session_token=[^;]*\).*/\1/p')
[[ -n $cookie ]] || fail "the sign-in link set no session cookie"
me=$(curl --silent --show-error --fail --header "cookie: $cookie" "$base/api/me")
[[ $me == *"\"email\":\"$email\""* ]] || fail "the session is not the one of $email: $me"
pass "sign-in through the outbox"

echo "The Docker image passes."
