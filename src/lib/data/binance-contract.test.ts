import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchTicker24h, fetchOrderBook, fetchAggTrades, fetchWhaleTrades } from './binance.ts';
let now = Date.now();
beforeEach(t => { assert.ok("mock" in t); now += 3_600_000; t.mock.method(Date, 'now', () => now); });
const ticker = () => ({ symbol: 'ETHBTC', priceChange: '0.001', priceChangePercent: '2', lastPrice: '0.05', highPrice: '0.06', lowPrice: '0.04', volume: '2', quoteVolume: '0.1', count: 1, openTime: now - 86_400_000, closeTime: now });

test('ticker: symbol/timestamps/unités et validation intégrale', async t => {
  let body: unknown = ticker(); t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  assert.equal((await fetchTicker24h('ETH/BTC'))?.quoteVolume, 0.1);
  for (const invalid of [{ ...ticker(), symbol: 'ETHUSDT' }, { ...ticker(), count: -1 }, { ...ticker(), volume: 'NaN' }, { ...ticker(), closeTime: now - 300_000 }, { ...ticker(), lastPrice: '' }]) {
    body = invalid; assert.equal(await fetchTicker24h('ETH/BTC'), null);
  }
});
test('order book: niveaux exacts, absence de filtre partiel, doublons/désordre/croisement rejetés', async t => {
  const valid = { bids: [['100', '2'], ['99', '1']], asks: [['101', '2'], ['102', '1']], lastUpdateId: 42 };
  let body: unknown = valid; t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const result = await fetchOrderBook('BTC/USDT', 2); assert.deepEqual(result?.bids, [[100, 2], [99, 1]]); assert.equal(result?.timestamp_basis, 'received');
  for (const invalid of [{ ...valid, bids: [['100', '-1']] }, { ...valid, bids: [['99', '1'], ['100', '2']] }, { ...valid, bids: [['100', '1'], ['100', '2']] }, { ...valid, bids: [['NaN', '1'], ['99', '2']] }, { ...valid, asks: [['100', '2']] }, { ...valid, lastUpdateId: '42' }]) {
    body = invalid; assert.equal(await fetchOrderBook('BTC/USDT', 2), null);
  }
});
test('trades/whales: seuil en BTC, ordre et IDs, aucune fausse équivalence USD', async t => {
  const trade = (a: number) => ({ a, p: '0.05', q: '2', T: now, m: false });
  let body: unknown = [trade(1), trade(2)];
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const trades = await fetchWhaleTrades('ETH/BTC', 0.09); assert.equal(trades.length, 2); assert.equal(trades[0].quoteQty, 0.1); assert.equal(trades[0].symbol, 'ETHBTC');
  for (const invalid of [[trade(1), trade(1)], [trade(2), trade(1)], [{ ...trade(1), m: 'false' }], [{ ...trade(1), T: now - 300_000 }], [{ ...trade(1), q: '0' }]]) {
    body = invalid; assert.deepEqual(await fetchAggTrades('ETH/BTC'), []);
  }
});
