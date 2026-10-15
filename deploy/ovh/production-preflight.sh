#!/usr/bin/env bash
set -euo pipefail

readonly MIDAS_ROOT=/opt/purama/apps/midas
readonly RUNTIME_DIR="$MIDAS_ROOT/runtime"
readonly SECRET_FILE="$RUNTIME_DIR/.env"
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

has_variable() {
  local name=$1
  grep -qE "^${name}=.+" "$SECRET_FILE"
}

check_mode "$RUNTIME_DIR" 700
check_mode "$SECRET_FILE" 600
check_mode "$RUNTIME_DIR/valkey.password" 600
check_mode "$RUNTIME_DIR/valkey.acl" 600

required_variables=(
  NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY
  SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY CRON_SECRET MIDAS_ALERT_SENTRY_DSN
  LIVE_TRADING_ENABLED METAAPI_TOKEN METAAPI_ACCOUNT_ID METAAPI_REGION
  KRAKEN_API_KEY KRAKEN_API_SECRET
)
for provider in KRAKEN VANTAGE; do
  for suffix in MAX_ORDER_NOTIONAL MAX_EXPOSURE MAX_DAILY_LOSS MAX_OPEN_POSITIONS MAX_LEVERAGE MAX_DATA_AGE_MS MAX_SPREAD_BPS MAX_SLIPPAGE_BPS; do
    required_variables+=("MIDAS_${provider}_RISK_${suffix}")
  done
done

for name in "${required_variables[@]}"; do
  has_variable "$name" && pass "variable:$name" || fail "variable:$name"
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
docker ps --format '{{.Names}}' | grep -qx n8n-traefik-1 && pass 'traefik-running' || fail 'traefik-running'

if docker ps --format '{{.Ports}}' | grep -Eq '(^|,)0\.0\.0\.0:4620->|(^|,)\[::\]:4620->'; then
  fail 'public-port-4620-conflict'
else
  pass 'public-port-4620-free'
fi

if [[ "$failures" -ne 0 ]]; then
  printf 'PREFLIGHT_FAIL count=%d\n' "$failures"
  exit 1
fi
printf 'PREFLIGHT_OK\n'
