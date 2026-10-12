import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { ProviderReadError } from './provider-validation.ts';
mock.module('@/lib/cache/upstash', { namedExports: { cacheGetOrSet: async (_key: string, load: () => Promise<unknown>) => load() } });
process.env.COINMARKETCAP_API_KEY = 'synthetic';
process.env.ETHERSCAN_API_KEY = 'synthetic';
const cg = await import('./coingecko.ts');
const fg = await import('./fear-greed.ts');
const cmc = await import('./coinmarketcap.ts');
const es = await import('./etherscan.ts');
const defi = await import('./defillama.ts');
const readers = [
  { name: 'CoinGecko', read: (signal?: AbortSignal) => cg.getPrice(['bitcoin'], { timeoutMs: 20, signal }), throws: true },
  { name: 'FearGreed', read: (signal?: AbortSignal) => fg.getCurrentIndex({ timeoutMs: 20, signal }), throws: true },
  { name: 'CoinMarketCap', read: (signal?: AbortSignal) => cmc.fetchQuote('BTC', { timeoutMs: 20, signal }), throws: false },
  { name: 'Etherscan', read: (signal?: AbortSignal) => es.fetchEthPrice({ timeoutMs: 20, signal }), throws: false },
  { name: 'DeFiLlama', read: (signal?: AbortSignal) => defi.getTVL('synthetic', { timeoutMs: 20, signal }), throws: true },
];
for (const reader of readers) test(`${reader.name}: refus, timeout non coopératif, annulation et aucun relais`, async t => {
  let mode: number | string = 401;
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    if (mode === 'hang') return new Promise<Response>(() => {});
    if (mode === 'malformed') return new Response('{');
    return new Response(null, { status: Number(mode), headers: mode === 429 ? { 'Retry-After': '60' } : {} });
  });
  const unavailable = async (signal?: AbortSignal, reason?: string) => {
    if (reader.throws) await assert.rejects(reader.read(signal), error => {
      assert.ok(error instanceof ProviderReadError);
      if (reason) assert.ok(error.message.endsWith(reason));
      assert.ok(!error.message.includes('synthetic'));
      return true;
    });
    else assert.equal(await reader.read(signal), null);
  };
  for (mode of [401, 403, 'malformed', 'hang']) {
    const before = urls.length;
    await unavailable(undefined, mode === 'hang' ? 'timeout' : undefined);
    assert.equal(urls.length - before, 1);
  }
  mode = 'hang';
  const controller = new AbortController();
  const pending = unavailable(controller.signal, 'cancelled');
  await new Promise(resolve => setTimeout(resolve, 1)); controller.abort(); await pending;
  const before = urls.length;
  await unavailable(controller.signal, 'cancelled'); assert.equal(urls.length, before);
  mode = 429; await unavailable();
  const refused = urls.length; await unavailable(undefined, 'provider_cooldown'); assert.equal(urls.length, refused);
  assert.equal(new Set(urls.map(url => new URL(url).origin)).size, 1);
});

test('le statut 202 reste accepté mais résultat inconnu, jamais confirmation fournisseur', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 202 }));
  // Separate origin, unaffected by the refused providers above.
  const { providerJSON } = await import('./provider-validation.ts');
  await assert.rejects(providerJSON('https://controlled.invalid/read'), error => {
    assert.ok(error instanceof ProviderReadError);
    assert.equal(error.state, 'unknown'); assert.deepEqual(error.phases, ['sent', 'accepted', 'unknown']);
    return true;
  });
});
