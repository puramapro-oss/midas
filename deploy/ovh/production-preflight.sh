#!/usr/bin/env bash
set -euo pipefail

readonly MIDAS_ROOT=/opt/purama/apps/midas
readonly RUNTIME_DIR="$MIDAS_ROOT/runtime"
readonly SECRET_FILE="$RUNTIME_DIR/.env"
readonly SUPABASE_ROOT="$MIDAS_ROOT/production/supabase"
readonly SUPABASE_SECRET_FILE="$SUPABASE_ROOT/runtime.conf"
readonly RELEASE_ROOT="${MIDAS_DEPLOY_ROOT:-}"

failures=0

pass() { printf 'PASS %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; failures=$((failures + 1)); }

check_mode() {
  local path=$1 expected=$2 actual
  if [[ ! -e "$path" ]]; then
    fail "missing:$path"
    return
  fi
  actual=$(stat -c '%a' "$path")
  [[ "$actual" == "$expected" ]] && pass "mode:$path:$expected" || fail "mode:$path:$actual(expected:$expected)"
}

check_owner() {
  local path=$1 expected=$2 actual
  if [[ ! -e "$path" ]]; then
    fail "missing:$path"
    return
  fi
  actual=$(stat -c '%u:%g' "$path")
  [[ "$actual" == "$expected" ]] && pass "owner:$path:$expected" || fail "owner:$path:$actual(expected:$expected)"
}

has_variable() {
  local name=$1
  grep -qE "^${name}=.+" "$SECRET_FILE"
}

has_supabase_variable() {
  local name=$1
  grep -qE "^${name}=.+" "$SUPABASE_SECRET_FILE" 2>/dev/null
}

supabase_variable_length_is() {
  local name=$1 expected=$2 value
  value=$(sed -n "s/^${name}=//p" "$SUPABASE_SECRET_FILE" | tail -n 1)
  [[ ${#value} -eq $expected ]]
}

variables_are_distinct() {
  local name=$1 staging_file="$MIDAS_ROOT/staging/runtime/.env"
  local production_value staging_value
  production_value=$(sed -n "s/^${name}=//p" "$SECRET_FILE" | tail -n 1)
  staging_value=$(sed -n "s/^${name}=//p" "$staging_file" | tail -n 1)
  [[ -n "$production_value" && ( -z "$staging_value" || "$production_value" != "$staging_value" ) ]]
}

encryption_key_is_valid() {
  local file=$1
  [[ $(grep -c '^ENCRYPTION_KEY=' "$file") -eq 1 ]] && grep -qE '^ENCRYPTION_KEY=[[:xdigit:]]{64}$' "$file"
}

check_mode "$RUNTIME_DIR" 700
check_mode "$SECRET_FILE" 600
check_mode "$RUNTIME_DIR/valkey.password" 600
check_mode "$RUNTIME_DIR/valkey.acl" 600
check_owner "$RUNTIME_DIR/valkey.password" 1001:1001
check_owner "$RUNTIME_DIR/valkey.acl" 999:1000
check_mode "$SUPABASE_ROOT" 700
check_mode "$SUPABASE_SECRET_FILE" 600

required_variables=(
  NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY
  SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY CRON_SECRET MIDAS_ALERT_SENTRY_DSN
  LIVE_TRADING_ENABLED
  KRAKEN_API_KEY KRAKEN_API_SECRET ENCRYPTION_KEY
)
# MetaApi/Vantage is retired from operational paths; its historical credentials
# and ceilings are not prerequisites for a new production release.
for provider in KRAKEN; do
  for suffix in MAX_ORDER_NOTIONAL MAX_EXPOSURE MAX_DAILY_LOSS MAX_OPEN_POSITIONS MAX_LEVERAGE MAX_DATA_AGE_MS MAX_SPREAD_BPS MAX_SLIPPAGE_BPS; do
    required_variables+=("MIDAS_${provider}_RISK_${suffix}")
  done
done

for name in "${required_variables[@]}"; do
  has_variable "$name" && pass "variable:$name" || fail "variable:$name"
done

encryption_key_is_valid "$SECRET_FILE" && pass 'encryption-key-shape:32-byte-hex' || fail 'encryption-key-shape:32-byte-hex'

for name in POSTGRES_PASSWORD JWT_SECRET ANON_KEY SERVICE_ROLE_KEY REALTIME_DB_ENC_KEY SECRET_KEY_BASE DASHBOARD_PASSWORD; do
  has_supabase_variable "$name" && pass "supabase-variable:$name" || fail "supabase-variable:$name"
done

if supabase_variable_length_is REALTIME_DB_ENC_KEY 16; then
  pass 'supabase-variable-shape:REALTIME_DB_ENC_KEY:16-bytes'
else
  fail 'supabase-variable-shape:REALTIME_DB_ENC_KEY:must-be-16-bytes'
fi

for name in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY CRON_SECRET \
  KRAKEN_API_KEY KRAKEN_API_SECRET ENCRYPTION_KEY; do
  variables_are_distinct "$name" && pass "staging-separated:$name" || fail "staging-separated:$name"
done

if grep -q '^LIVE_TRADING_ENABLED=false$' "$SECRET_FILE"; then
  pass 'live-trading-disabled'
else
  fail 'live-trading-must-equal-false'
fi

if [[ -n "$RELEASE_ROOT" && "$RELEASE_ROOT" == "$MIDAS_ROOT/releases/"* && -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" ]]; then
  pass 'immutable-release-root'
else
  fail 'MIDAS_DEPLOY_ROOT-must-name-an-existing-immutable-release'
fi

docker network inspect supabase_default >/dev/null 2>&1 && pass 'network:supabase_default' || fail 'network:supabase_default'
if docker network inspect purama-midas-supabase-production >/dev/null 2>&1; then
  pass 'network:purama-midas-supabase-production'
else
  fail 'network:purama-midas-supabase-production'
fi
docker ps --format '{{.Names}}' | grep -qx n8n-traefik-1 && pass 'traefik-running' || fail 'traefik-running'

if docker ps --format '{{.Ports}}' | grep -Eq '(^|,)0\.0\.0\.0:4620->|(^|,)\[::\]:4620->'; then
  fail 'public-port-4620-conflict'
else
  pass 'public-port-4620-free'
fi

if docker ps --format '{{.Ports}}' | grep -Eq '(^|,)0\.0\.0\.0:4622->|(^|,)\[::\]:4622->|(^|,)0\.0\.0\.0:4624->|(^|,)\[::\]:4624->'; then
  fail 'production-loopback-port-exposed-publicly'
else
  pass 'production-loopback-ports-not-public'
fi

if [[ "$failures" -ne 0 ]]; then
  printf 'PREFLIGHT_FAIL count=%d\n' "$failures"
  exit 1
fi
printf 'PREFLIGHT_OK\n'
