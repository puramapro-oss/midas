import test from 'node:test';
import assert from 'node:assert/strict';

test('Binance stays disabled; Kraken read verification cannot attest trade permission', async t => {
  let constructed = 0; let sandbox = 0; let malformed = false;
  const configurations: Array<Record<string, unknown>> = [];
  class Exchange {
    constructor(configuration: Record<string, unknown>) { constructed++; configurations.push(configuration); }
    setSandboxMode(value: boolean) { assert.equal(value, true); sandbox++; }
    async fetchBalance() { return malformed ? { total: { BTC: NaN } } : { total: { BTC: 1 } }; }
  }
  t.mock.module('ccxt', { defaultExport: { binance: Exchange, bybit: Exchange, okx: Exchange, kraken: Exchange, coinbase: Exchange } });
  const { createExchangeClient } = await import('./ccxt-client.ts');
  for (const name of ['coinbase', 'kraken'] as const) assert.throws(() => createExchangeClient(name, { apiKey: 'synthetic', secret: 'synthetic', testnet: true }), /Sandbox unavailable/);
  assert.equal(constructed, 0);
  for (const name of ['binance', 'bybit', 'okx'] as const) createExchangeClient(name, { apiKey: 'synthetic', secret: 'synthetic', testnet: true });
  assert.equal(sandbox, 3);
  t.mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
  t.mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'synthetic' } } }) } }) } });
  const { POST } = await import('../../app/api/exchange/test/route.ts');
  const request = (exchange = 'kraken', testnet = false) => new Request('http://localhost/api/exchange/test', { method: 'POST', body: JSON.stringify({ exchange, apiKey: 'synthetic-key', apiSecret: 'synthetic-secret', testnet }) });
  const disabled = await POST(request('binance')); assert.equal(disabled.status, 400);
  assert.equal(constructed, 3);
  assert.equal((await POST(request('kraken', true))).status, 422);
  assert.equal(constructed, 3);
  const good = await POST(request()); assert.equal(good.status, 200); const result = await good.json();
  assert.equal(result.state, 'read_verified'); assert.equal(result.tradingPermission, 'unknown'); assert.equal(result.activated, false);
  const krakenConfiguration = configurations.at(-1);
  assert.equal(typeof krakenConfiguration?.nonce, 'function');
  const krakenNonce = krakenConfiguration?.nonce as () => number;
  const nonce1 = krakenNonce(); const nonce2 = krakenNonce();
  assert.ok(nonce1 >= Date.now() * 1_000 - 1_000_000);
  assert.ok(nonce2 > nonce1);
  malformed = true; const invalid = await POST(request()); assert.equal(invalid.status, 502); assert.equal((await invalid.json()).state, 'unknown');
  assert.equal(constructed, 5);
});
