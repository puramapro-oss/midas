// Controlled adapter latency only. No sockets, credentials, orders or DB.
import { performance } from 'node:perf_hooks';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fetchKlinesWithSource } from '../../../src/lib/exchange/binance-public.ts';
import { fetchMarketPrices } from '../../../src/lib/data/market-prices.ts';
import { MetaApiConnector } from '../../../src/lib/brokers/metaapi/connector.ts';
import { FundedNextConnector } from '../../../src/lib/brokers/fundednext/connector.ts';

const account = { balance: 1000, equity: 1100, margin: 200, freeMargin: 900, currency: 'EUR' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let scenario = 'valid'; let adapter = ''; let sends = 0;
globalThis.fetch = async url => {
  sends++;
  const parsed = new URL(String(url));
  assert.ok(['api.binance.com', 'api.coingecko.com', 'controlled-bridge.invalid'].includes(parsed.hostname));
  if (parsed.pathname.endsWith('account-information')) return Response.json(account);
  await wait(2);
  if (scenario === 'timeout') return new Promise(() => {});
  if (scenario === 'malformed') return Response.json({ invalid: true });
  if (scenario !== 'valid') return Response.json({}, { status: Number(scenario), headers: scenario === '429' ? { 'Retry-After': '30' } : {} });
  if (adapter === 'binance_public_candles') {
    const end = Number(parsed.searchParams.get('endTime')) + 1;
    return Response.json(Array.from({ length: 10 }, (_, i) => {
      const time = end - (10 - i) * 60_000; return [time, '100', '110', '90', '105', '2', time + 59_999];
    }));
  }
  if (adapter === 'coingecko_indicative_prices') return Response.json({ bitcoin: { usd: 100, usd_24h_change: 0, usd_24h_vol: 2, last_updated_at: Math.floor(Date.now() / 1000) } });
  return Response.json({ symbol: 'EURUSD', bid: 1.1, ask: 1.2, time: new Date().toISOString() });
};
const quantiles = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = q => Number(sorted[Math.ceil(sorted.length * q) - 1].toFixed(3));
  return { n: sorted.length, p50_ms: at(.5), p95_ms: at(.95), p99_ms: at(.99), max_ms: at(1) };
};
const results = [];
for (adapter of ['binance_public_candles', 'coingecko_indicative_prices', 'metaapi_market_snapshot', 'fundednext_market_snapshot']) {
  const rows = [];
  for (scenario of [...Array(100).fill('valid'), 'malformed', '401', '403', '500', 'timeout', '429']) {
    let run;
    if (adapter === 'binance_public_candles') run = () => fetchKlinesWithSource('BTC/USDT', '1m', 10, undefined, { timeoutMs: 250 });
    else if (adapter === 'coingecko_indicative_prices') run = () => fetchMarketPrices(['bitcoin'], { timeoutMs: 250 });
    else {
      const options = { userId: 'synthetic-user', fetchImpl: globalThis.fetch, timeoutMs: 250 };
      const connector = adapter === 'metaapi_market_snapshot'
        ? new MetaApiConnector({ token: 'synthetic-token-00000000', accountId: 'synthetic-account' }, options)
        : new FundedNextConnector({ login: '10001', password: 'synthetic-password', server: 'Synthetic-Demo', programPhase: 'evaluation' }, options);
      await connector.connect();
      run = () => connector.getMarketSnapshot('EUR/USD');
    }
    const callsBefore = sends; const start = performance.now(); let confirmed = false; let outcome;
    try {
      const result = await run();
      confirmed = adapter === 'binance_public_candles' ? result.candles.length === 10 : adapter === 'coingecko_indicative_prices' ? result.prices !== null : Number.isFinite(result.bid);
      outcome = result.read?.state ?? (confirmed ? 'confirmed' : 'failed');
    } catch (error) { outcome = error.state ?? 'failed'; }
    const duration_ms = performance.now() - start;
    assert.equal(confirmed, scenario === 'valid', `${adapter} / ${scenario}`);
    rows.push({ scenario, duration_ms, confirmed, outcome, controlled_fetch_calls: sends - callsBefore });
  }
  results.push({ adapter, ...quantiles(rows.map(r => r.duration_ms)), errors: rows.filter(r => !r.confirmed).length,
    by_scenario: Object.fromEntries([...new Set(rows.map(r => r.scenario))].map(name => {
      const group = rows.filter(r => r.scenario === name);
      return [name, { ...quantiles(group.map(r => r.duration_ms)), errors: group.filter(r => !r.confirmed).length,
        outcomes: [...new Set(group.map(r => r.outcome))], controlled_fetch_calls: group.reduce((sum, r) => sum + r.controlled_fetch_calls, 0) }];
    })) });
}
const report = { proof: 'MOCK_ADAPTER_LATENCY_ONLY', provider_live: false, timestamp: new Date().toISOString(),
  environment: { node: process.version, platform: process.platform, arch: process.arch, os_release: os.release(), cpu: os.cpus()[0]?.model,
    concurrency: 1, artificial_response_delay_ms: 2, timeout_ms: 250, quantile_method: 'nearest rank', warmup: 'none; first read included',
    scope: 'real adapter code with controlled fetch, excludes connect for MetaApi/FundedNext, excludes DNS/TLS/network/provider time' }, results };
writeFileSync(new URL('./latency-lot1-dependencies.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
