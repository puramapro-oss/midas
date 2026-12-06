import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
mock.module('@/lib/cache/upstash', { namedExports: {
  cacheGetOrSet: async (_key: string, load: () => Promise<unknown>) => load(),
} });
// This file runs with env -i; only synthetic access strings are installed.
process.env.COINMARKETCAP_API_KEY = 'synthetic';
process.env.ETHERSCAN_API_KEY = 'synthetic';
const cg = await import('./coingecko.ts');
const fg = await import('./fear-greed.ts');
const cmc = await import('./coinmarketcap.ts');
const es = await import('./etherscan.ts');
const defi = await import('./defillama.ts');
const now = () => Math.floor(Date.now() / 1000);

test('CoinGecko refuse prix périmé, partiel, autre devise et nombres invalides', async t => {
  let body: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  for (body of [{ bitcoin: { usd: 1 } }, { bitcoin: { usd: -1, last_updated_at: now() } },
    { bitcoin: { eur: 1, last_updated_at: now() } }, { bitcoin: { usd: 1, last_updated_at: now() - 600 } },
    { ethereum: { usd: 1, last_updated_at: now() } }]) await assert.rejects(cg.getPrice(['bitcoin']));
  body = { bitcoin: { usd: 1, last_updated_at: now(), usd_24h_vol: 0, usd_24h_change: -2 } };
  assert.deepEqual(await cg.getPrice(['bitcoin'], { includeVolume: true, include24hChange: true }), body);
});
test('CoinGecko marché refuse doublons, mauvais identifiant et prix null', async t => {
  let body: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const row = { market_cap: 1, market_cap_rank: 1, high_24h: 1, low_24h: 1, circulating_supply: 1, total_supply: null, ath: 1, atl: 1, price_change_24h: 0, price_change_percentage_24h: 0, price_change_percentage_7d_in_currency: 0, price_change_percentage_30d_in_currency: 0, ath_change_percentage: 0, atl_change_percentage: 0, id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', current_price: 1, total_volume: 0, last_updated: new Date().toISOString() };
  for (body of [[], [row, row], [{ ...row, id: 'ethereum' }], [{ ...row, current_price: null }]]) await assert.rejects(cg.getMarketData(['bitcoin']));
  body = [row]; assert.equal((await cg.getMarketData(['bitcoin']))[0].id, 'bitcoin');
});
test('CoinGecko historique conserve dates/volumes, refuse désordre, doublons et hors bornes', async t => {
  let points = [[Date.now() - 3600000, 1], [Date.now() - 1000, 2]];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ prices: points, market_caps: points, total_volumes: points }));
  assert.deepEqual((await cg.getHistoricalPrices('bitcoin', 1)).prices, points);
  points.reverse(); await assert.rejects(cg.getHistoricalPrices('bitcoin', 1));
  points = [points[0], points[0]]; await assert.rejects(cg.getHistoricalPrices('bitcoin', 1));
  points = [[Date.now() - 3 * 86400000, 1]]; await assert.rejects(cg.getHistoricalPrices('bitcoin', 1));
});
test('Fear & Greed refuse valeur tronquée, classification inventée, date ancienne et erreur API', async t => {
  let body: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const row = { value: '50', value_classification: 'Neutral', timestamp: String(now()) };
  for (const patch of [{ value: '50x' }, { value: '101' }, { value_classification: 'fake' }, { timestamp: String(now() - 172800) }]) {
    body = { data: [{ ...row, ...patch }], metadata: { error: null } }; await assert.rejects(fg.getCurrentIndex());
  }
  body = { data: [row], metadata: { error: null } }; assert.equal((await fg.getCurrentIndex()).value, 50);
  body = { data: [row], metadata: { error: 'synthetic-provider-error' } }; await assert.rejects(fg.getCurrentIndex());
  assert.throws(() => fg.fearGreedToSignal(NaN));
});
test('Fear & Greed historique garde ordre fournisseur et refuse jours dupliqués/troués', async t => {
  const row = { value: '50', value_classification: 'Neutral', timestamp: String(now()) };
  let data = [row, { ...row, timestamp: String(now() - 86400) }];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data, metadata: { error: null } }));
  assert.equal((await fg.getHistorical(2))[0].timestamp, row.timestamp);
  data = [row, row]; await assert.rejects(fg.getHistorical(2));
  data = [row, { ...row, timestamp: String(now() - 3 * 86400) }]; await assert.rejects(fg.getHistorical(2));
});
test('CoinMarketCap ne substitue pas le premier symbole ni une identité ambiguë', async t => {
  const quote = { id: 1, name: 'Bitcoin', slug: 'bitcoin', cmc_rank: 1, num_market_pairs: 1, circulating_supply: 1, total_supply: 1, max_supply: null, symbol: 'BTC', quote: { USD: { percent_change_1h: 0, percent_change_24h: 0, percent_change_7d: 0, market_cap: 1, market_cap_dominance: 1, price: 1, volume_24h: 0, last_updated: new Date().toISOString() } } };
  let data: unknown = { ETH: [{ ...quote, symbol: 'ETH' }] };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ status: { error_code: 0 }, data }));
  assert.equal(await cmc.fetchQuote('BTC'), null);
  data = { BTC: [quote, { ...quote, id: 2 }] }; assert.equal(await cmc.fetchQuote('BTC'), null);
  data = { BTC: [quote] }; assert.equal((await cmc.fetchQuote('BTC'))?.symbol, 'BTC');
});
test('Etherscan statut 0 et faux résultats ne deviennent jamais un prix ou une liste', async t => {
  let body: unknown = { status: '0', result: 'rate limit reached' };
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  assert.equal(await es.fetchEthPrice(), null);
  assert.deepEqual(await es.fetchWhaleTxs('0x' + '1'.repeat(40)), []);
  body = { status: '1', result: { ethusd: 'NaN' } }; assert.equal(await es.fetchEthPrice(), null);
});
test('Etherscan conserve ETH/USD et ETH/BTC, endpoint Ethereum explicite', async t => {
  const result = { ethusd: '1000.25', ethbtc: '0.04', ethusd_timestamp: String(now()), ethbtc_timestamp: String(now()) };
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input); assert.equal(url.pathname, '/v2/api'); assert.equal(url.searchParams.get('chainid'), '1');
    return Response.json({ status: '1', result });
  });
  assert.deepEqual(await es.fetchEthPrice(), result);
});
test('DeFiLlama variation 7 jours utilise 7 jours réels, pas la septième ligne', () => {
  const base = Math.floor(Date.now() / 86400000) * 86400;
  const history = Array.from({ length: 31 }, (_, i) => ({ date: base - (30 - i) * 86400, totalLiquidityUSD: i + 1 }));
  const trend = defi.analyzeTVLTrend(history);
  assert.equal(trend.change7d, (31 - 24) / 24 * 100);
  assert.equal(trend.change30d, 3000);
  assert.throws(() => defi.analyzeTVLTrend(history.slice(1)));
  assert.throws(() => defi.analyzeTVLTrend([history[0], history[0]]));
});
test('DeFiLlama ne fabrique pas TVL zéro ou variation nulle sur historique incomplet', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ name: 'Synthetic', tvl: [], currentChainTvls: {} }));
  await assert.rejects(defi.getTVL('synthetic'));
});

test('Etherscan préserve les décimales et entiers chaîne, refuse doublon et mauvais compte', async t => {
  const address = '0x' + '1'.repeat(40);
  const tx = { blockNumber: '12', timeStamp: String(now()), hash: '0x' + 'a'.repeat(64), from: address, to: '0x' + '2'.repeat(40), value: '123456789012345678901', gas: '21000', gasPrice: '1000000', isError: '0', input: '0x' };
  let result: unknown = [tx];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ status: '1', result }));
  assert.equal((await es.fetchWhaleTxs(address, 12))[0].value, tx.value);
  result = [tx, tx]; assert.deepEqual(await es.fetchWhaleTxs(address, 12), []);
  result = [{ ...tx, from: tx.to }]; assert.deepEqual(await es.fetchWhaleTxs(address, 12), []);
  result = { LastBlock: '12', SafeGasPrice: '1.01', ProposeGasPrice: '1.02', FastGasPrice: '1.03', suggestBaseFee: '0.0001', gasUsedRatio: '0.4,0.5' };
  assert.equal((await es.fetchGasOracle())?.suggestBaseFee, '0.0001');
  result = { ...(result as object), FastGasPrice: '-2' }; assert.equal(await es.fetchGasOracle(), null);
});

test('DeFiLlama conserve référence UTC 7j et refuse une référence absente', async t => {
  const day = Math.floor(Date.now() / 86400000) * 86400;
  let history = Array.from({ length: 8 }, (_, i) => ({ date: day - (7 - i) * 86400, totalLiquidityUSD: i + 1 }));
  t.mock.method(globalThis, 'fetch', async () => Response.json(history));
  assert.equal((await defi.getChainTVL('Ethereum')).change7d, 700);
  history = history.slice(1); await assert.rejects(defi.getChainTVL('Ethereum'));
  history.reverse(); await assert.rejects(defi.getChainTVL('Ethereum'));
});

test('CoinMarketCap refuse erreur métier, liste dupliquée et devise globale manquante', async t => {
  let body: unknown = { status: { error_code: 1008 }, data: {} };
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  assert.equal(await cmc.fetchQuote('BTC'), null);
  body = { status: { error_code: 0 }, data: [{ id: 1 }, { id: 1 }] };
  assert.deepEqual(await cmc.fetchTopListings(2), []);
  body = { status: { error_code: 0 }, data: { quote: { EUR: { total_market_cap: 1 } } } };
  assert.equal(await cmc.fetchGlobalMetrics(), null);
  body = { status: { error_code: 0 }, data: { active_cryptocurrencies: 1, total_cryptocurrencies: 2, active_market_pairs: 1, active_exchanges: 1, btc_dominance: 50, eth_dominance: 20, quote: { USD: { total_market_cap: 1, total_volume_24h: 0, total_market_cap_yesterday_percentage_change: -1, last_updated: new Date().toISOString() } } } };
  assert.equal((await cmc.fetchGlobalMetrics())?.quote.USD.total_volume_24h, 0);
});
