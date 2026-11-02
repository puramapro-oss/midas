// Synthetic process fixture. No network, production environment or credentials.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { executeLiveIntent } from '../../../src/lib/live-execution/engine';
import { MetaApiExecutionAdapter } from '../../../src/lib/live-execution/adapters';
import { PostgresLiveExecutionLedger } from '../../../src/lib/live-execution/postgres-ledger';
import type { LiveExecutionIntent, LiveExecutionRecord, ProviderReceipt, RiskContext } from '../../../src/lib/live-execution/types';

const [directory, phase] = process.argv.slice(2);
if (!directory?.startsWith('/private/tmp/midas-t1-process-fixture-') ||
    !['crash_before_receipt', 'crash_after_partial', 'recover', 'halted', 'replay_stress'].includes(phase)) {
  throw new Error('INVALID_SYNTHETIC_RUN');
}
let networkAttempts = 0;
globalThis.fetch = async () => { networkAttempts++; throw new Error('NETWORK_FORBIDDEN'); };
process.umask(0o077);
const ledgerFile = join(directory, 'ledger.json');
const providerFile = join(directory, 'fictitious-provider.json');
const write = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value), { mode: 0o600, flush: true });
if (!existsSync(ledgerFile)) write(ledgerFile, { records: {}, events: [] });
if (!existsSync(providerFile)) write(providerFile, { submissions: 0, reads: 0 });
const now = 10000;
const intent: LiveExecutionIntent = { idempotencyKey: 'process-fixture-open-0001', ownerId: 'fixture-owner',
  credentialOwnerId: 'fixture-owner', provider: 'metaapi', symbol: 'ETHUSD', side: 'buy', type: 'market',
  quantity: 0.01, expectedPrice: 2400, stopLoss: 2390, takeProfit: 2420, operation: 'open' };
const risk: RiskContext = { now, marketObservedAt: now - 1, referencePrice: 2400, killSwitchObservedAt: now - 1,
  killSwitch: phase === 'halted' ? 'armed' : 'clear', userEmergencyStop: false, tradingPermission: 'enabled',
  withdrawalsEnabled: false, credentialProvider: 'metaapi', quantityMultiplier: 1, positionSignedQuantity: 0,
  currentExposure: 0, dailyLoss: 0, openPositions: 0, observedSpreadBps: 5, estimatedSlippageBps: 5,
  limits: { maxOrderNotional: 100, maxExposure: 500, maxDailyLoss: 25, maxOpenPositions: 3, maxLeverage: 1,
    maxDataAgeMs: 5000, maxSpreadBps: 25, maxSlippageBps: 20 } };
const environment = { LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED', NIYAMA_LIVE_EXECUTION: 'APPROVED',
  LIVE_TRADING_APPROVAL_REF: 'fixture:simulation-only', MIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL: '100',
  MIDAS_VANTAGE_RISK_MAX_EXPOSURE: '500', MIDAS_VANTAGE_RISK_MAX_DAILY_LOSS: '25', MIDAS_VANTAGE_RISK_MAX_OPEN_POSITIONS: '3',
  MIDAS_VANTAGE_RISK_MAX_LEVERAGE: '1', MIDAS_VANTAGE_RISK_MAX_DATA_AGE_MS: '5000', MIDAS_VANTAGE_RISK_MAX_SPREAD_BPS: '25',
  MIDAS_VANTAGE_RISK_MAX_SLIPPAGE_BPS: '20' };
const rpc = { async rpc(name: string, args: Record<string, unknown>) {
  const disk = JSON.parse(readFileSync(ledgerFile, 'utf8')) as {
    records: Record<string, LiveExecutionRecord>; events: Array<{ state: string; receipt?: ProviderReceipt }> };
  const key = String(args.p_durable_key);
  if (name === 'prepare_live_execution_intent_guarded') {
    if (disk.records[key]) return { data: { inserted: false, record: disk.records[key] }, error: null };
    const record: LiveExecutionRecord = { intent: args.p_intent as LiveExecutionIntent, state: 'prepared', updatedAt: now };
    disk.records[key] = record;
    disk.events.push({ state: 'prepared' });
    write(ledgerFile, disk);
    return { data: { inserted: true, record }, error: null };
  }
  if (name !== 'mark_live_execution_intent' || !disk.records[key]) throw new Error('INVALID_FIXTURE_RPC');
  const receipt = args.p_receipt as ProviderReceipt | undefined;
  const record: LiveExecutionRecord = { ...disk.records[key], state: args.p_state as LiveExecutionRecord['state'],
    ...(receipt ? { receipt, providerOrderId: receipt.providerOrderId } : {}), updatedAt: now };
  disk.records[key] = record;
  disk.events.push({ state: record.state, ...(receipt ? { receipt } : {}) });
  write(ledgerFile, disk);
  if (phase === 'crash_after_partial' && record.state === 'submitted') process.kill(process.pid, 'SIGKILL');
  return { data: record, error: null };
} };
const trade = async () => {
  const provider = JSON.parse(readFileSync(providerFile, 'utf8'));
  provider.submissions++;
  write(providerFile, provider);
  if (phase === 'crash_before_receipt') process.kill(process.pid, 'SIGKILL');
  return { orderId: 'fictitious-order', positionId: 'fictitious-position', stringCode: 'TRADE_RETCODE_DONE_PARTIAL',
    filledVolume: 0.005, openPrice: 2400, commission: -0.01, time: now };
};
const readOrder = async () => {
  const provider = JSON.parse(readFileSync(providerFile, 'utf8'));
  provider.reads++;
  write(providerFile, provider);
  return { orderId: 'fictitious-order', positionId: 'fictitious-position', state: 'ORDER_STATE_FILLED',
    filledVolume: 0.01, openPrice: 2400, commission: -0.02, time: now };
};
const adapter = new MetaApiExecutionAdapter({ trade, readOrder });
const ledger = new PostgresLiveExecutionLedger(rpc, null, '1');
const samples: number[] = [];
let result;
for (let i = 0; i < (phase === 'replay_stress' ? 250 : 1); i++) {
  const started = performance.now();
  result = await executeLiveIntent({ intent, risk, environment, ledger, adapter });
  samples.push(performance.now() - started);
}
samples.sort((a, b) => a - b);
process.stdout.write(JSON.stringify({ phase, result, networkAttempts,
  provider: JSON.parse(readFileSync(providerFile, 'utf8')),
  ledger: JSON.parse(readFileSync(ledgerFile, 'utf8')),
  sample_count: samples.length, median_ms: samples[Math.floor(samples.length * 0.5)],
  p95_ms: samples[Math.floor(samples.length * 0.95)] }) + '\n');
