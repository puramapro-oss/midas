// Actual legacy adapter entry points; controlled fetch and cache, no network/Redis.
import { mock } from 'node:test';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
mock.module('@/lib/cache/upstash', { namedExports: { cacheGetOrSet: async (_key, load) => load() } });
process.env.COINMARKETCAP_API_KEY = 'synthetic';
process.env.ETHERSCAN_API_KEY = 'synthetic';
const cg = await import('../../../src/lib/data/coingecko.ts');
const fg = await import('../../../src/lib/data/fear-greed.ts');
const cmc = await import('../../../src/lib/data/coinmarketcap.ts');
const es = await import('../../../src/lib/data/etherscan.ts');
const defi = await import('../../../src/lib/data/defillama.ts');
let scenario = 'valid', adapter = '', sends = 0;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
globalThis.fetch = async url => {
  sends++;
  assert.ok(['api.coingecko.com', 'api.alternative.me', 'pro-api.coinmarketcap.com', 'api.etherscan.io', 'api.llama.fi'].includes(new URL(url).hostname));
  await wait(2);
  if (scenario === 'timeout') return new Promise(() => {});
  if (scenario === 'malformed') return Response.json({ invalid: true });
  if (scenario !== 'valid') return new Response(null, { status: Number(scenario), headers: scenario === '429' ? { 'Retry-After': '60' } : {} });
  const now = Math.floor(Date.now() / 1000);
  if (adapter === 'CoinGecko') return Response.json({ bitcoin: { usd: 1, last_updated_at: now } });
  if (adapter === 'FearGreed') return Response.json({ data: [{ value: '50', value_classification: 'Neutral', timestamp: String(now) }], metadata: { error: null } });
  if (adapter === 'CoinMarketCap') return Response.json({ status: { error_code: 0 }, data: { BTC: [{ id: 1, name: 'Bitcoin', slug: 'bitcoin', symbol: 'BTC', cmc_rank: 1, num_market_pairs: 1, circulating_supply: 1, total_supply: 1, max_supply: null, quote: { USD: { price: 1, volume_24h: 0, percent_change_1h: 0, percent_change_24h: 0, percent_change_7d: 0, market_cap: 1, market_cap_dominance: 1, last_updated: new Date().toISOString() } } }] } });
  if (adapter === 'Etherscan') return Response.json({ status: '1', result: { ethusd: '1000', ethbtc: '0.01', ethusd_timestamp: String(now), ethbtc_timestamp: String(now) } });
  return Response.json({ name: 'Synthetic', currentChainTvls: { Ethereum: 1 }, tvl: [{ date: now, totalLiquidityUSD: 1 }] });
};
const options = { timeoutMs: 250 };
const readers = { CoinGecko: () => cg.getPrice(['bitcoin'], options), FearGreed: () => fg.getCurrentIndex(options), CoinMarketCap: () => cmc.fetchQuote('BTC', options), Etherscan: () => es.fetchEthPrice(options), DeFiLlama: () => defi.getTVL('synthetic', options) };
const quantiles = values => {
  const sorted = values.toSorted((a,b) => a-b), at = q => Number(sorted[Math.ceil(sorted.length*q)-1].toFixed(3));
  return { n: sorted.length, p50_ms: at(.5), p95_ms: at(.95), p99_ms: at(.99), max_ms: at(1) };
};
const results = [];
for (adapter of Object.keys(readers)) {
  const rows = [];
  for (scenario of [...Array(100).fill('valid'), 'malformed', '401', '403', '500', 'timeout', '429']) {
    const before = sends, start = performance.now(); let confirmed = false, outcome;
    try { const value = await readers[adapter](); confirmed = value !== null; outcome = confirmed ? 'confirmed' : 'unavailable_legacy_null'; }
    catch (error) { outcome = error.state ?? 'invalid_payload'; }
    const duration_ms = performance.now() - start;
    assert.equal(confirmed, scenario === 'valid', `${adapter}/${scenario}`);
    rows.push({ scenario, duration_ms, confirmed, outcome, calls: sends - before });
  }
  results.push({ adapter, ...quantiles(rows.map(r => r.duration_ms)), errors: rows.filter(r => !r.confirmed).length,
    by_scenario: Object.fromEntries([...new Set(rows.map(r => r.scenario))].map(key => {
      const group = rows.filter(r => r.scenario === key);
      return [key, { ...quantiles(group.map(r => r.duration_ms)), errors: group.filter(r => !r.confirmed).length, outcomes: [...new Set(group.map(r => r.outcome))], controlled_fetch_calls: group.reduce((sum,r) => sum+r.calls, 0) }];
    })) });
}
const report = { proof: 'MOCK_ADAPTER_LATENCY_ONLY', provider_live: false, timestamp: new Date().toISOString(), environment: { node: process.version, platform: process.platform, arch: process.arch, os_release: os.release(), cpu: os.cpus()[0]?.model, concurrency: 1, artificial_response_delay_ms: 2, timeout_ms: 250, quantile_method: 'nearest rank', warmup: 'none; first read included', scope: 'Actual adapters, controlled fetch/cache. Excludes DNS/TLS/provider/Redis.' }, results };
writeFileSync(new URL('./latency.json', import.meta.url), JSON.stringify(report, null, 2)+'\n');
console.log(JSON.stringify(report));
