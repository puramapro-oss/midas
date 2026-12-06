import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchMarketPrices } from './market-prices.ts';
test('USD explicite et horodatage observé, sans conversion implicite', async t => {
  const row = { usd: 123, usd_24h_change: -2, usd_24h_vol: 0, last_updated_at: Math.floor(Date.now() / 1000) };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.match(url, /vs_currencies=usd/); assert.match(url, /include_last_updated_at=true/);
    return Response.json({ bitcoin: row });
  });
  const result = await fetchMarketPrices(['bitcoin']);
  assert.deepEqual(result.prices, { bitcoin: row }); assert.equal(result.currency, 'USD'); assert.equal(result.indicative, true);
});
test('aucun prix partiel, négatif, sans volume ou périmé', async t => {
  let body: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  for (const row of [null, {}, { bitcoin: { usd: -1 } }, { bitcoin: { usd: 1, usd_24h_change: 0, usd_24h_vol: 2, last_updated_at: 1 } }]) {
    body = row; assert.equal((await fetchMarketPrices(['bitcoin'])).prices, null);
  }
});
test('identifiants invalides rejetés avant requête', async () => {
  await assert.rejects(fetchMarketPrices(['bitcoin&vs_currencies=eur']));
});
