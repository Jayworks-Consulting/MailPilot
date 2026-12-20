#!/usr/bin/env bash
# Installs MailPilot the way HOSTING.md says (docker compose with Caddy) on this machine, checks it, and removes it.
# It uses its own project name, so the volumes of a real installation are never touched. Needs ports 80 and 443 free.
#   bash scripts/docker-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -e .env ] && { echo "There is already a .env here; run this in a fresh copy."; exit 1; }

dc() { docker compose -p mailpilot-dockertest "$@"; }
admin="test-admin-$RANDOM$RANDOM" operator="test-operator-$RANDOM$RANDOM" jar="$(mktemp)"
cleanup() {
  code=$?
  [ "$code" = 0 ] || dc logs --no-color --tail 80 || true
  dc down -v >/dev/null 2>&1 || true
  rm -f .env "$jar"
  exit "$code"
}
trap cleanup EXIT
printf 'MAILPILOT_DOMAIN=localhost\nMAILPILOT_ADMIN_PASSWORD=%s\nMAILPILOT_OPERATOR_PASSWORD=%s\n' "$admin" "$operator" > .env

# Caddy makes its own certificate for "localhost", hence -k
get() { curl -ks --max-time 20 -b "$jar" -c "$jar" "$@"; }
post() { local path="$1" body="$2"; shift 2; get -H 'Content-Type: application/json' -d "$body" "$@" "https://localhost$path"; }
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected $3, got $2"; exit 1; fi; }
wait_up() { for _ in $(seq 60); do get -f https://localhost/healthz >/dev/null && return; sleep 2; done; echo "FAIL it never answered"; exit 1; }
healthy() {
  for _ in $(seq 45); do
    s="$(docker inspect -f '{{.State.Health.Status}}' "$(dc ps -q mailpilot)")"
    [ "$s" = starting ] || break; sleep 2
  done
  echo "$s"
}

dc up -d --build
wait_up
check "answers over https through Caddy" "$(get https://localhost/healthz)" '{"ok":true}'
check "container health check" "$(healthy)" healthy
check "http is sent to https" "$(curl -s -o /dev/null -w '%{http_code}' http://localhost/)" 308
check "signed-out visitors cannot read contacts" "$(get -o /dev/null -w '%{http_code}' https://localhost/api/contacts)" 401
check "operator password from .env works" "$(post /api/login "{\"password\":\"$operator\"}" -o /dev/null -w '%{http_code}')" 200
rm -f "$jar"
check "admin password works" "$(post /api/login "{\"password\":\"$admin\"}" -o /dev/null -w '%{http_code}')" 200
check "can add a contact" "$(post /api/contacts '{"email":"kept@example.test"}' -o /dev/null -w '%{http_code}')" 200

# what an update or a server restart does: the containers are replaced, the volume stays
dc down
dc up -d
wait_up
rm -f "$jar"
post /api/login "{\"password\":\"$admin\"}" >/dev/null
check "the contact is still there after replacing the containers" "$(get 'https://localhost/api/contacts?q=kept' | grep -c 'kept@example.test')" 1
echo "The Docker install works."
