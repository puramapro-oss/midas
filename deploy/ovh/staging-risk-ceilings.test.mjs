import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const compose = await readFile(new URL('./compose.staging.yaml', import.meta.url), 'utf8')
const appEnvironment = compose.slice(compose.indexOf('  app:'), compose.indexOf('  valkey:'))
const suffixes = [
  'MAX_ORDER_NOTIONAL',
  'MAX_EXPOSURE',
  'MAX_DAILY_LOSS',
  'MAX_OPEN_POSITIONS',
  'MAX_LEVERAGE',
  'MAX_DATA_AGE_MS',
  'MAX_SPREAD_BPS',
  'MAX_SLIPPAGE_BPS',
]

function readCeiling(prefix, suffix) {
  const name = `${prefix}${suffix}`
  const match = appEnvironment.match(new RegExp(`^\\s+${name}: "([^"]+)"$`, 'm'))
  assert.ok(match, `${name} must be explicit in the staging app environment`)
  const value = Number(match[1])
  assert.ok(Number.isFinite(value) && value > 0, `${name} must be positive and finite`)
  return value
}

test('staging has complete provider-specific server risk ceilings', () => {
  for (const prefix of ['MIDAS_KRAKEN_RISK_', 'MIDAS_VANTAGE_RISK_']) {
    const values = Object.fromEntries(suffixes.map(suffix => [suffix, readCeiling(prefix, suffix)]))
    assert.ok(Number.isSafeInteger(values.MAX_OPEN_POSITIONS))
    assert.ok(values.MAX_ORDER_NOTIONAL <= values.MAX_EXPOSURE)
  }
})

test('staging ceilings stay server-side and cannot enable live trading', () => {
  assert.match(appEnvironment, /LIVE_TRADING_ENABLED: "false"/)
  assert.doesNotMatch(compose.slice(compose.indexOf('  watchdog:')), /MIDAS_(?:KRAKEN|VANTAGE)_RISK_/)
})
