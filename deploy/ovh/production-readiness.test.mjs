import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const compose = await readFile(new URL('./compose.yaml', import.meta.url), 'utf8')
const staging = await readFile(new URL('./compose.staging.yaml', import.meta.url), 'utf8')
const supabase = await readFile(new URL('./supabase.production.yaml', import.meta.url), 'utf8')
const app = compose.slice(compose.indexOf('  app:'), compose.indexOf('\n  valkey:\n'))
const watchdog = compose.slice(compose.indexOf('  watchdog:'), compose.indexOf('\n  live-worker:\n'))
const liveWorker = compose.slice(compose.indexOf('  live-worker:'), compose.indexOf('\n  analysis-worker:'))
const analysisWorker = compose.slice(compose.indexOf('  analysis-worker:'), compose.indexOf('\nnetworks:'))
const preflight = await readFile(new URL('./production-preflight.sh', import.meta.url), 'utf8')
const rollback = await readFile(new URL('./rollback-production.sh', import.meta.url), 'utf8')

const riskSuffixes = [
  'MAX_ORDER_NOTIONAL',
  'MAX_EXPOSURE',
  'MAX_DAILY_LOSS',
  'MAX_OPEN_POSITIONS',
  'MAX_LEVERAGE',
  'MAX_DATA_AGE_MS',
  'MAX_SPREAD_BPS',
  'MAX_SLIPPAGE_BPS',
]

test('production remains fail-closed and requires provider-specific server ceilings', () => {
  assert.match(app, /LIVE_TRADING_ENABLED: "false"/)
  assert.match(app, /MIDAS_D2_DECISION: "A"/)
  assert.match(app, /NIYAMA_LIVE_EXECUTION: "DENIED"/)
  assert.match(watchdog, /LIVE_TRADING_ENABLED: "false"/)
  assert.match(liveWorker, /LIVE_TRADING_ENABLED: "false"/)
  assert.match(liveWorker, /MIDAS_D2_DECISION: "A"/)
  assert.match(liveWorker, /NIYAMA_LIVE_EXECUTION: "DENIED"/)
  assert.match(analysisWorker, /LIVE_TRADING_ENABLED: "false"/)
  assert.match(analysisWorker, /MIDAS_D2_DECISION: "A"/)
  assert.match(analysisWorker, /NIYAMA_LIVE_EXECUTION: "DENIED"/)
  assert.match(analysisWorker, /\/api\/cron\/deep-analysis|analysis-worker\.mjs/)

  for (const provider of ['KRAKEN', 'VANTAGE']) {
    for (const suffix of riskSuffixes) {
      const name = `MIDAS_${provider}_RISK_${suffix}`
      assert.ok(
        app.includes(`${name}: \${${name}:?production ${provider === 'KRAKEN' ? 'Kraken' : 'Vantage'}`),
        `${name} must be an explicit required production input`,
      )
    }
  }
})

test('production public URLs and Traefik TLS route are exact', () => {
  for (const name of ['AUTH_URL', 'NEXTAUTH_URL', 'SITE_URL', 'NEXT_PUBLIC_SITE_URL']) {
    assert.ok(app.includes(`${name}: https://midas.purama.dev`), name)
  }
  assert.match(app, /traefik\.http\.routers\.midas\.rule: Host\(`midas\.purama\.dev`\)/)
  assert.match(app, /traefik\.http\.routers\.midas\.entrypoints: websecure/)
  assert.match(app, /traefik\.http\.routers\.midas\.tls: "true"/)
  assert.match(app, /traefik\.http\.routers\.midas\.tls\.certresolver: mytlschallenge/)
  assert.match(app, /traefik\.enable: \$\{MIDAS_PRODUCTION_PUBLIC_ROUTING_ENABLED:-false\}/)
  assert.match(app, /127\.0\.0\.1:4624:3000/)
  assert.doesNotMatch(app, /0\.0\.0\.0:4624/)
})

test('production isolation, persistence and rollback prerequisites stay distinct from staging', () => {
  assert.match(compose, /read_only: true/)
  assert.match(compose, /no-new-privileges:true/)
  assert.match(compose, /name: purama-midas-valkey\n/)
  assert.match(compose, /internal: true/)
  assert.match(compose, /name: purama-midas-valkey-data/)
  assert.match(compose, /name: purama-midas-supabase-production/)
  assert.match(app, /SUPABASE_URL: http:\/\/midas-supabase-kong-production:8000/)
  assert.match(supabase, /name: purama-midas-supabase-production/)
  assert.match(supabase, /127\.0\.0\.1:4622:8000/)
  assert.doesNotMatch(supabase, /0\.0\.0\.0:4622/)
  assert.match(compose, /\/opt\/purama\/apps\/midas\/runtime\/\.env/)
  assert.match(staging, /\/opt\/purama\/apps\/midas\/staging\/runtime\/\.env/)
  assert.doesNotMatch(app, /BINANCE_/)
  for (const name of [
    'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET',
    'METAAPI_TOKEN', 'KRAKEN_API_KEY', 'KRAKEN_API_SECRET',
  ]) assert.ok(preflight.includes(name), `preflight separation: ${name}`)
  assert.match(
    preflight,
    /-n "\$production_value" && \( -z "\$staging_value" \|\| "\$production_value" != "\$staging_value" \)/,
    'a production secret remains separated when staging is intentionally not configured',
  )
  assert.match(preflight, /supabase_variable_length_is REALTIME_DB_ENC_KEY 16/)
  assert.match(preflight, /check_owner "\$RUNTIME_DIR\/valkey\.password" 1001:1001/)
  assert.match(preflight, /check_owner "\$RUNTIME_DIR\/valkey\.acl" 999:1000/)
  assert.match(rollback, /services=\(app watchdog\)/)
  assert.match(rollback, /docker rm -f purama-midas-live-worker/)
  assert.match(rollback, /up -d --no-build --no-deps "\$\{services\[@\]\}"/)
})
