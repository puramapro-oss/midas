import test from 'node:test';
import assert from 'node:assert/strict';

test('testnet never falls through to live; read verification cannot attest trade permission', async t => {
  let constructed = 0; let sandbox = 0; let malformed = false;
  class Exchange { constructor() { constructed++; } setSandboxMode(value: boolean) { assert.equal(value, true); sandbox++; } async fetchBalance() { return malformed ? { total: { BTC: NaN } } : { total: { BTC: 1 } }; } }
  t.mock.module('ccxt', { defaultExport: { binance: Exchange, bybit: Exchange, okx: Exchange, kraken: Exchange, coinbase: Exchange } });
  const { createExchangeClient } = await import('./ccxt-client.ts');
  for (const name of ['coinbase', 'kraken'] as const) assert.throws(() => createExchangeClient(name, { apiKey: 'synthetic', secret: 'synthetic', testnet: true }), /Sandbox unavailable/);
  assert.equal(constructed, 0);
  for (const name of ['binance', 'bybit', 'okx'] as const) createExchangeClient(name, { apiKey: 'synthetic', secret: 'synthetic', testnet: true });
  assert.equal(sandbox, 3);
  t.mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
  t.mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'synthetic' } } }) } }) } });
  const { POST } = await import('../../app/api/exchange/test/route.ts');
  const request = (exchange = 'binance') => new Request('http://localhost/api/exchange/test', { method: 'POST', body: JSON.stringify({ exchange, apiKey: 'synthetic-key', apiSecret: 'synthetic-secret', testnet: true }) });
  const good = await POST(request()); assert.equal(good.status, 200); const result = await good.json();
  assert.equal(result.state, 'read_verified'); assert.equal(result.tradingPermission, 'unknown'); assert.equal(result.activated, false);
  malformed = true; const invalid = await POST(request()); assert.equal(invalid.status, 502); assert.equal((await invalid.json()).state, 'unknown');
  assert.equal((await POST(request('kraken'))).status, 422);
});
