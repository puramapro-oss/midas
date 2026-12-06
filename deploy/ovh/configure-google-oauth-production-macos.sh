#!/usr/bin/env bash
set -euo pipefail

readonly OVH_HOST="${MIDAS_OVH_HOST:-purama-ovh}"
readonly PRODUCTION_FILE=/opt/purama/apps/midas/production/supabase/google-oauth.secret
readonly STAGING_FILE=/opt/purama/apps/midas/staging/supabase/google-oauth.secret

validate_client_id() {
  [[ "$1" =~ ^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$ ]]
}

validate_client_secret() {
  [[ ${#1} -ge 10 && ${#1} -le 256 && "$1" =~ ^[A-Za-z0-9_-]+$ ]]
}

if [[ "${1:-}" == "--self-test" ]]; then
  validate_client_id '123456789-example.apps.googleusercontent.com'
  validate_client_secret 'GOCSPX-example_123456789'
  ! validate_client_id 'invalid client id'
  ! validate_client_secret 'invalid secret with spaces'
  printf 'PASS google-oauth-secure-input-self-test\n'
  exit 0
fi

if [[ "$(uname -s)" != Darwin ]] || ! command -v osascript >/dev/null; then
  printf 'FAIL macOS secure dialog unavailable\n' >&2
  exit 1
fi

prompt_hidden() {
  local prompt=$1
  osascript - "$prompt" <<'APPLESCRIPT'
on run argv
  tell application "System Events"
    activate
    set answer to display dialog (item 1 of argv) default answer "" with hidden answer buttons {"Annuler", "Continuer"} default button "Continuer" cancel button "Annuler"
    return text returned of answer
  end tell
end run
APPLESCRIPT
}

client_id=$(prompt_hidden 'MIDAS production — collez le Google OAuth Client ID')
client_secret=$(prompt_hidden 'MIDAS production — collez le Google OAuth Client Secret')
if ! validate_client_id "$client_id"; then
  printf 'FAIL invalid Google OAuth client id; no write\n' >&2
  exit 1
fi
if ! validate_client_secret "$client_secret"; then
  printf 'FAIL invalid Google OAuth client secret; no write\n' >&2
  exit 1
fi

umask 077
local_dir=$(mktemp -d "${TMPDIR:-/tmp}/midas-google-oauth.XXXXXX")
remote_file="/tmp/midas-google-oauth.$$.secret"
cleanup() {
  client_id=''; client_secret=''
  rm -rf "$local_dir"
  ssh "$OVH_HOST" "rm -f '$remote_file'" >/dev/null 2>&1 || true
}
trap cleanup EXIT HUP INT TERM
printf 'GOTRUE_EXTERNAL_GOOGLE_ENABLED=true\nGOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=%s\nGOTRUE_EXTERNAL_GOOGLE_SECRET=%s\n' \
  "$client_id" "$client_secret" >"$local_dir/google-oauth.secret"
client_id=''; client_secret=''

scp -q "$local_dir/google-oauth.secret" "$OVH_HOST:$remote_file"
ssh "$OVH_HOST" "bash -s -- '$remote_file' '$PRODUCTION_FILE' '$STAGING_FILE'" <<'REMOTE'
set -euo pipefail
incoming=$1
production=$2
staging=$3
fail() { printf 'FAIL %s; no write\n' "$1" >&2; exit 1; }
[[ $(stat -c '%a' "$incoming") == 600 ]] || fail 'unsafe transfer permissions'
[[ $(grep -c '^GOTRUE_EXTERNAL_GOOGLE_ENABLED=true$' "$incoming") == 1 ]] || fail 'provider enable flag invalid'
[[ $(grep -Ec '^GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$' "$incoming") == 1 ]] || fail 'client id invalid'
[[ $(grep -Ec '^GOTRUE_EXTERNAL_GOOGLE_SECRET=[A-Za-z0-9_-]{10,256}$' "$incoming") == 1 ]] || fail 'client secret invalid'
[[ $(wc -l <"$incoming") == 3 ]] || fail 'unexpected input'
if [[ -f "$staging" ]]; then
  production_id=$(sed -n 's/^GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=//p' "$incoming")
  production_secret=$(sed -n 's/^GOTRUE_EXTERNAL_GOOGLE_SECRET=//p' "$incoming")
  staging_id=$(sed -n 's/^GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=//p' "$staging")
  staging_secret=$(sed -n 's/^GOTRUE_EXTERNAL_GOOGLE_SECRET=//p' "$staging")
  [[ -z "$staging_id" || "$production_id" != "$staging_id" ]] || fail 'client id equals staging'
  [[ -z "$staging_secret" || "$production_secret" != "$staging_secret" ]] || fail 'client secret equals staging'
fi
install -d -o root -g root -m 700 "$(dirname "$production")"
if [[ -f "$production" ]]; then
  backup="${production}.backup.$(date -u +%Y%m%dT%H%M%SZ)"
  install -o root -g root -m 600 "$production" "$backup"
fi
install -o root -g root -m 600 "$incoming" "$production"
config=$(docker inspect purama-midas-supabase-auth-production --format '{{ index .Config.Labels "com.docker.compose.project.config_files" }}')
env_file=$(docker inspect purama-midas-supabase-auth-production --format '{{ index .Config.Labels "com.docker.compose.project.environment_file" }}')
[[ "$config" == /opt/purama/apps/midas/releases/*/source/deploy/ovh/supabase.production.yaml ]] || fail 'unexpected production compose path'
[[ "$env_file" == /opt/purama/apps/midas/production/supabase/runtime.conf ]] || fail 'unexpected production environment path'
docker compose --env-file "$env_file" -f "$config" up -d --no-deps --force-recreate auth >/dev/null
for _ in $(seq 1 20); do
  [[ $(docker inspect purama-midas-supabase-auth-production --format '{{.State.Health.Status}}') == healthy ]] && break
  sleep 1
done
[[ $(docker inspect purama-midas-supabase-auth-production --format '{{.State.Health.Status}}') == healthy ]] || fail 'production auth unhealthy'
status=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 \
  'http://127.0.0.1:4622/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Fmidas.purama.dev%2Fapi%2Fauth%2Fcallback')
[[ "$status" == 302 ]] || fail "Google authorization probe HTTP $status"
printf 'PASS Google OAuth production configured; auth healthy; authorization redirect accepted\n'
REMOTE
