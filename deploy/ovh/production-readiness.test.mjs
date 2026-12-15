import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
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

  for (const provider of ['KRAKEN']) {
    for (const suffix of riskSuffixes) {
      const name = `MIDAS_${provider}_RISK_${suffix}`
      assert.ok(
        app.includes(`${name}: \${${name}:?production Kraken`),
        `${name} must be an explicit required production input`,
      )
    }
  }
  assert.doesNotMatch(app, /MIDAS_VANTAGE_RISK_/)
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
    'KRAKEN_API_KEY', 'KRAKEN_API_SECRET',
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

const activeFixture = Object.freeze({
  NEXT_PUBLIC_SUPABASE_URL: 'https://production.invalid',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-production-anon',
  SUPABASE_URL: 'http://supabase.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'synthetic-production-service-role',
  CRON_SECRET: 'synthetic-production-cron',
  MIDAS_ALERT_SENTRY_DSN: 'https://sentry.invalid/fixture',
  LIVE_TRADING_ENABLED: 'false',
  KRAKEN_API_KEY: 'synthetic-production-kraken-key',
  KRAKEN_API_SECRET: 'synthetic-production-kraken-secret',
  ENCRYPTION_KEY: 'ab'.repeat(32),
  ...Object.fromEntries(riskSuffixes.map(suffix => [`MIDAS_KRAKEN_RISK_${suffix}`, '1'])),
})

const expectedDockerReads = [
  'network inspect supabase_default',
  'network inspect purama-midas-supabase-production',
  'ps --format {{.Names}}',
  'ps --format {{.Ports}}',
  'ps --format {{.Ports}}',
]

// Run the actual shell checks against synthetic files. Only the fixed root is
// redirected; stat/docker are closed allowlists, so neither the host vault nor
// a Docker daemon is accessed. No process environment or provider key is copied.
async function runIsolatedPreflight({ values = {}, staging = {}, system = {}, outsideRelease = false } = {}) {
  const rootDeclaration = 'readonly MIDAS_ROOT=/opt/purama/apps/midas'
  assert.equal(preflight.split(rootDeclaration).length, 2)
  const source = preflight.replace(rootDeclaration, 'readonly MIDAS_ROOT="$1"')
  const directory = await mkdtemp(join(tmpdir(), 'midas-production-preflight-'))
  const root = join(directory, 'midas')
  const bin = join(directory, 'bin')
  const release = join(root, 'releases', 'a'.repeat(40))
  const dockerLog = join(directory, 'docker-reads.log')
  const envText = entries => Object.entries(entries)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([name, value]) => `${name}=${value}`).join('\n') + '\n'
  try {
    for (const path of [bin, join(root, 'runtime'), join(root, 'staging/runtime'),
      join(root, 'production/supabase'), join(release, 'source/deploy/ovh')]) {
      await mkdir(path, { recursive: true, mode: 0o700 })
    }
    await writeFile(join(root, 'runtime/.env'), envText({ ...activeFixture, ...values }), { mode: 0o600 })
    await writeFile(join(root, 'staging/runtime/.env'), envText(staging), { mode: 0o600 })
    await writeFile(join(root, 'production/supabase/runtime.conf'), envText({
      POSTGRES_PASSWORD: 'synthetic-postgres', JWT_SECRET: 'synthetic-jwt',
      ANON_KEY: 'synthetic-anon', SERVICE_ROLE_KEY: 'synthetic-service-role',
      REALTIME_DB_ENC_KEY: 'x'.repeat(16), SECRET_KEY_BASE: 'synthetic-key-base',
      DASHBOARD_PASSWORD: 'synthetic-dashboard',
    }), { mode: 0o600 })
    for (const name of ['valkey.password', 'valkey.acl']) {
      await writeFile(join(root, 'runtime', name), 'synthetic-valkey-fixture\n', { mode: 0o600 })
    }
    await writeFile(join(release, 'source/deploy/ovh/compose.yaml'), 'name: synthetic-release\n', { mode: 0o600 })
    await writeFile(join(bin, 'stat'), `#!/usr/bin/env bash
set -euo pipefail
[[ "$#" -eq 3 && "$1" == '-c' && "$3" == "$MIDAS_PREFLIGHT_FIXTURE_ROOT/"* ]] || exit 81
case "$2" in
  %a)
    case "$3" in
      "$MIDAS_PREFLIGHT_FIXTURE_ROOT/runtime") printf '%s\\n' "\${MIDAS_PREFLIGHT_RUNTIME_MODE:-700}" ;;
      "$MIDAS_PREFLIGHT_FIXTURE_ROOT/production/supabase") printf '700\\n' ;;
      *) printf '600\\n' ;;
    esac ;;
  %u:%g)
    case "$3" in
      */valkey.password) printf '%s\\n' "\${MIDAS_PREFLIGHT_PASSWORD_OWNER:-1001:1001}" ;;
      */valkey.acl) printf '999:1000\\n' ;;
      *) exit 82 ;;
    esac ;;
  *) exit 83 ;;
esac
`, { mode: 0o700 })
    await writeFile(join(bin, 'docker'), `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$MIDAS_PREFLIGHT_DOCKER_LOG"
case "$*" in
  'network inspect supabase_default'|'network inspect purama-midas-supabase-production')
    [[ "\${MIDAS_PREFLIGHT_MISSING_NETWORK:-}" != "$3" ]] ;;
  'ps --format {{.Names}}') printf '%s\\n' "\${MIDAS_PREFLIGHT_TRAEFIK_NAME-n8n-traefik-1}" ;;
  'ps --format {{.Ports}}') printf '%s\\n' "\${MIDAS_PREFLIGHT_PORTS:-}" ;;
  *) printf 'UNEXPECTED_DOCKER_COMMAND\\n' >&2; exit 84 ;;
esac
`, { mode: 0o700 })
    // chmod is explicit because a restrictive runner umask can remove execute.
    await chmod(join(bin, 'stat'), 0o700)
    await chmod(join(bin, 'docker'), 0o700)
    const result = spawnSync('bash', ['-s', '--', root], {
      input: source,
      encoding: 'utf8',
      timeout: 10_000,
      env: {
        PATH: `${bin}:/usr/bin:/bin`, LC_ALL: 'C',
        MIDAS_DEPLOY_ROOT: outsideRelease ? join(directory, 'outside-release') : release,
        MIDAS_PREFLIGHT_FIXTURE_ROOT: root,
        MIDAS_PREFLIGHT_DOCKER_LOG: dockerLog,
        ...system,
      },
    })
    assert.ifError(result.error)
    assert.equal(result.stderr, '')
    assert.deepEqual((await readFile(dockerLog, 'utf8')).trim().split('\n'), expectedDockerReads)
    for (const name of ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
      'CRON_SECRET', 'KRAKEN_API_KEY', 'KRAKEN_API_SECRET', 'ENCRYPTION_KEY']) {
      const value = values[name] ?? activeFixture[name]
      assert.ok(!result.stdout.includes(value), `${name} must not be printed`)
    }
    return { status: result.status, stdout: result.stdout.replaceAll(root, '<fixture>') }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('the complete production preflight passes without retired MetaApi/Vantage configuration', async () => {
  const result = await runIsolatedPreflight()
  assert.equal(result.status, 0, result.stdout)
  assert.match(result.stdout, /^PREFLIGHT_OK$/m)
  assert.match(result.stdout, /^PASS live-trading-disabled$/m)
  assert.doesNotMatch(result.stdout, /^FAIL |METAAPI_|MIDAS_VANTAGE_/m)
})

test('historical MetaApi/Vantage values do not become deployment requirements or enable live', async () => {
  const retired = {
    METAAPI_TOKEN: 'synthetic-retired-token', METAAPI_ACCOUNT_ID: 'synthetic-retired-account',
    METAAPI_REGION: 'synthetic-retired-region',
    ...Object.fromEntries(riskSuffixes.map(suffix => [`MIDAS_VANTAGE_RISK_${suffix}`, 'unused'])),
  }
  const result = await runIsolatedPreflight({ values: retired, staging: retired })
  assert.equal(result.status, 0, result.stdout)
  assert.match(result.stdout, /^PASS live-trading-disabled$/m)
  assert.doesNotMatch(result.stdout, /METAAPI_|MIDAS_VANTAGE_|synthetic-retired/)
})

test('every Kraken ceiling and active credential remains required with no implicit default', async () => {
  for (const name of [...riskSuffixes.map(suffix => `MIDAS_KRAKEN_RISK_${suffix}`),
    'KRAKEN_API_KEY', 'KRAKEN_API_SECRET', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET']) {
    const result = await runIsolatedPreflight({ values: { [name]: null } })
    assert.equal(result.status, 1, name)
    assert.ok(result.stdout.includes(`FAIL variable:${name}\n`), result.stdout)
    assert.doesNotMatch(result.stdout, /^PREFLIGHT_OK$/m)
  }
})

test('active production values must remain separate from staging', async () => {
  for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET', 'KRAKEN_API_KEY', 'KRAKEN_API_SECRET', 'ENCRYPTION_KEY']) {
    const result = await runIsolatedPreflight({ staging: { [name]: activeFixture[name] } })
    assert.equal(result.status, 1, name)
    assert.ok(result.stdout.includes(`FAIL staging-separated:${name}\n`), result.stdout)
  }
})

test('live, encryption, immutable release, permissions and private-network gates remain enforced', async () => {
  const cases = [
    [{ values: { LIVE_TRADING_ENABLED: 'true' } }, 'live-trading-must-equal-false'],
    [{ values: { ENCRYPTION_KEY: 'invalid-synthetic-key' } }, 'encryption-key-shape:32-byte-hex'],
    [{ outsideRelease: true }, 'MIDAS_DEPLOY_ROOT-must-name-an-existing-immutable-release'],
    [{ system: { MIDAS_PREFLIGHT_RUNTIME_MODE: '755' } }, 'mode:<fixture>/runtime:755(expected:700)'],
    [{ system: { MIDAS_PREFLIGHT_PASSWORD_OWNER: '0:0' } }, 'owner:<fixture>/runtime/valkey.password:0:0(expected:1001:1001)'],
    [{ system: { MIDAS_PREFLIGHT_MISSING_NETWORK: 'purama-midas-supabase-production' } }, 'network:purama-midas-supabase-production'],
    [{ system: { MIDAS_PREFLIGHT_TRAEFIK_NAME: '' } }, 'traefik-running'],
    [{ system: { MIDAS_PREFLIGHT_PORTS: '0.0.0.0:4620->3000/tcp' } }, 'public-port-4620-conflict'],
    [{ system: { MIDAS_PREFLIGHT_PORTS: '0.0.0.0:4622->8000/tcp' } }, 'production-loopback-port-exposed-publicly'],
    [{ system: { MIDAS_PREFLIGHT_PORTS: '[::]:4624->3000/tcp' } }, 'production-loopback-port-exposed-publicly'],
  ]
  for (const [options, expected] of cases) {
    const result = await runIsolatedPreflight(options)
    assert.equal(result.status, 1, expected)
    assert.ok(result.stdout.includes(`FAIL ${expected}\n`), result.stdout)
    assert.doesNotMatch(result.stdout, /^PREFLIGHT_OK$/m)
  }
})
