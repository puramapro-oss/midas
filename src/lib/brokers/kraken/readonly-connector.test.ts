import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BrokerAuthError, BrokerConnectionError, BrokerTimeoutError, BrokerValidationError } from '../errors.ts';
import { KrakenReadonlyConnector, type KrakenReadonlyClient } from './readonly-connector.ts';

const NOW = 1_800_000_000_000;

function fakeClient(overrides: Partial<KrakenReadonlyClient> = {}): KrakenReadonlyClient {
  return {
    loadMarkets: async () => ({}),
    fetchBalance: async () => ({ total: { EUR: 12, BTC: 0.25, USD: 0 }, timestamp: NOW - 10 }),
    fetchOpenOrders: async () => [],
    fetchClosedOrders: async () => [],
    fetchMyTrades: async () => [],
    market: (symbol) => ({ symbol, active: true, precision: { amount: 8, price: 1 },
      limits: { amount: { min: 0.0001 }, cost: { min: 5 } } }),
    close: async () => undefined,
    ...overrides,
  };
}

function connector(client: KrakenReadonlyClient, extra: ConstructorParameters<typeof KrakenReadonlyConnector>[1] = {}) {
  return new KrakenReadonlyConnector({ apiKey: 'synthetic-key', secret: 'synthetic-secret' }, {
    now: () => NOW,
    sleep: async () => undefined,
    clientFactory: () => client,
    ...extra,
  });
}

test('Kraken reader synchronizes balances as spot positions without zero holdings', async () => {
  const reader = connector(fakeClient());
  await reader.connect();
  assert.deepEqual(await reader.syncPositions(), {
    rows: [{ asset: 'BTC', total: 0.25 }, { asset: 'EUR', total: 12 }],
    observedAt: new Date(NOW).toISOString(),
    freshness: 'provider',
  });
});

test('Kraken reader sends bounded offset pagination and exposes the next offset', async () => {
  let received: unknown;
  const client = fakeClient({ fetchClosedOrders: async (...args) => {
    received = args;
    return [{ id: 'o-1', symbol: 'BTC/EUR', status: 'closed', side: 'buy', type: 'limit',
      amount: 0.1, filled: 0.1, price: 50_000, timestamp: NOW - 100 }];
  } });
  const reader = connector(client);
  await reader.connect();
  const result = await reader.syncOrders('closed', { symbol: 'BTC/EUR', since: NOW - 1_000, limit: 1, offset: 20 });
  assert.deepEqual(received, ['BTC/EUR', NOW - 1_000, 1, { ofs: 20 }]);
  assert.equal(result.complete, false);
  assert.equal(result.nextOffset, 21);
  assert.equal(result.rows[0]?.clientOrderId, null);
});

test('Kraken reader synchronizes paginated trade history and preserves provider timestamps', async () => {
  const reader = connector(fakeClient({ fetchMyTrades: async () => [{ id: 't-1', order: 'o-1', symbol: 'ETH/EUR',
    timestamp: NOW - 200, side: 'sell', amount: 2, price: 3_000, cost: 6_000,
    fee: { cost: 1.5, currency: 'EUR' } }] }));
  await reader.connect();
  const result = await reader.syncHistory({ limit: 2 });
  assert.equal(result.complete, true);
  assert.equal(result.nextOffset, null);
  assert.deepEqual(result.rows[0]?.fee, { cost: 1.5, currency: 'EUR' });
  assert.equal(result.rows[0]?.timestamp, NOW - 200);
});

test('Kraken reader returns loaded symbol precision and rejects inactive markets', async () => {
  const reader = connector(fakeClient());
  await reader.connect();
  assert.deepEqual(reader.getSymbolPrecision('BTC/EUR'), {
    symbol: 'BTC/EUR', amount: 8, price: 1, minimumAmount: 0.0001, minimumCost: 5,
  });
  const inactive = connector(fakeClient({ market: () => ({ active: false, precision: { amount: 8, price: 1 } }) }));
  await inactive.connect();
  assert.throws(() => inactive.getSymbolPrecision('BTC/EUR'), BrokerValidationError);
});

test('Kraken reader rejects future timestamps and oversized pages', async () => {
  const future = connector(fakeClient({ fetchOpenOrders: async () => [{ id: 'o-1', symbol: 'BTC/EUR', status: 'open',
    side: 'buy', type: 'limit', amount: 1, filled: 0, timestamp: NOW + 60_001 }] }));
  await future.connect();
  await assert.rejects(() => future.syncOrders('open'), BrokerConnectionError);
  await assert.rejects(() => future.syncHistory({ limit: 101 }), BrokerValidationError);
});

test('Kraken reader maps provider failures without leaking messages and retries network reads', async () => {
  let calls = 0;
  const events: unknown[] = [];
  const reader = connector(fakeClient({ fetchBalance: async () => {
    calls += 1;
    if (calls === 1) throw Object.assign(new Error('contains-secret'), { name: 'NetworkError' });
    return { total: {} };
  } }), { audit: (event) => events.push(event) });
  await reader.connect();
  await reader.syncPositions();
  assert.equal(calls, 2);
  assert.equal(JSON.stringify(events).includes('contains-secret'), false);

  const denied = connector(fakeClient({ fetchBalance: async () => {
    throw Object.assign(new Error('raw-provider-payload'), { name: 'AuthenticationError' });
  } }));
  await denied.connect();
  await assert.rejects(() => denied.syncPositions(), (error) => error instanceof BrokerAuthError
    && !error.message.includes('raw-provider-payload'));
});

test('Kraken timeout invalidates the client and requires explicit reconnection', async () => {
  let closed = 0;
  const reader = connector(fakeClient({
    fetchBalance: async () => new Promise(() => undefined),
    close: async () => { closed += 1; },
  }), { timeoutMs: 5 });
  await reader.connect();
  await assert.rejects(() => reader.syncPositions(), BrokerTimeoutError);
  await assert.rejects(() => reader.syncPositions(), BrokerConnectionError);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(closed, 1);
});

test('Kraken credentials and pagination fail closed before provider construction', async () => {
  assert.throws(() => new KrakenReadonlyConnector({ apiKey: '', secret: '' }), BrokerValidationError);
  let constructed = false;
  const reader = new KrakenReadonlyConnector({ apiKey: 'synthetic-key', secret: 'synthetic-secret' }, {
    clientFactory: () => { constructed = true; return fakeClient(); },
  });
  await assert.rejects(() => reader.syncOrders('open', { offset: -1 }), BrokerValidationError);
  assert.equal(constructed, false);
});
