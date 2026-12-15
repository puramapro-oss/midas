import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BrokerConnectionError, BrokerTimeoutError } from '../errors.ts';
import { KrakenReadonlyConnector, type KrakenReadonlyAuditEvent, type KrakenReadonlyClient } from './readonly-connector.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function client(overrides: Partial<KrakenReadonlyClient> = {}): KrakenReadonlyClient {
  return { loadMarkets: async () => ({}), fetchBalance: async () => ({ total: { EUR: 7 } }),
    fetchOpenOrders: async () => [], fetchClosedOrders: async () => [], fetchMyTrades: async () => [],
    market: () => ({}), close: async () => undefined, ...overrides };
}

function reader(clients: KrakenReadonlyClient[], extra = {}) {
  return new KrakenReadonlyConnector({ apiKey: 'synthetic', secret: 'synthetic' }, {
    clientFactory: () => { const next = clients.shift(); assert.ok(next); return next; },
    timeoutMs: 1000, sleep: async () => undefined, ...extra,
  });
}

test('disconnect fences a pending market load and closes its obsolete client', async () => {
  const loaded = deferred<unknown>();
  const started = deferred<void>();
  let closed = 0;
  const connection = reader([client({ loadMarkets: () => { started.resolve(); return loaded.promise; },
    close: async () => { closed += 1; } })]);
  const pending = connection.connect();
  const rejected = assert.rejects(pending, BrokerConnectionError);
  await started.promise;
  await connection.disconnect();
  loaded.resolve({});
  await rejected;
  await assert.rejects(() => connection.syncPositions(), BrokerConnectionError);
  assert.equal(closed, 1);
});

test('a slow older connect cannot replace a newer connected client', async () => {
  const loaded = deferred<unknown>();
  const started = deferred<void>();
  const connection = reader([client({ loadMarkets: () => { started.resolve(); return loaded.promise; } }), client()]);
  const older = connection.connect();
  const rejected = assert.rejects(older, BrokerConnectionError);
  await started.promise;
  await connection.connect();
  loaded.resolve({});
  await rejected;
  assert.deepEqual((await connection.syncPositions()).rows, [{ asset: 'EUR', total: 7 }]);
});

test('a successful balance from before reconnect is rejected rather than returned', async () => {
  const balance = deferred<Awaited<ReturnType<KrakenReadonlyClient['fetchBalance']>>>();
  const started = deferred<void>();
  const connection = reader([client({ fetchBalance: () => { started.resolve(); return balance.promise; } }), client()]);
  await connection.connect();
  const pending = connection.syncPositions();
  const rejected = assert.rejects(pending, BrokerConnectionError);
  await started.promise;
  await connection.reconnect();
  balance.resolve({ total: { EUR: 999 } });
  await rejected;
  assert.deepEqual((await connection.syncPositions()).rows, [{ asset: 'EUR', total: 7 }]);
});

test('three old timeouts neither disconnect nor trip the new connection circuit', async () => {
  const balances = Array.from({ length: 3 }, () => deferred<Awaited<ReturnType<KrakenReadonlyClient['fetchBalance']>>>());
  const started = deferred<void>();
  let calls = 0;
  const connection = reader([client({ fetchBalance: () => {
    const request = balances[calls++]; assert.ok(request);
    if (calls === 3) started.resolve();
    return request.promise;
  } }), client()]);
  await connection.connect();
  const rejected = balances.map(() => assert.rejects(connection.syncPositions(), BrokerTimeoutError));
  await started.promise;
  await connection.reconnect();
  for (const balance of balances) balance.reject(Object.assign(new Error('synthetic timeout'), { name: 'RequestTimeout' }));
  await Promise.all(rejected);
  assert.deepEqual((await connection.syncPositions()).rows, [{ asset: 'EUR', total: 7 }]);
});

test('reconnect during retry backoff prevents another request on the old client', async () => {
  const sleeping = deferred<void>();
  const awake = deferred<void>();
  let calls = 0;
  const connection = reader([client({ fetchBalance: async () => {
    calls += 1;
    throw Object.assign(new Error('synthetic outage'), { name: 'NetworkError' });
  } }), client()], { sleep: () => { sleeping.resolve(); return awake.promise; } });
  await connection.connect();
  const rejected = assert.rejects(connection.syncPositions(), BrokerConnectionError);
  await sleeping.promise;
  await connection.reconnect();
  awake.resolve();
  await rejected;
  assert.equal(calls, 1);
  assert.deepEqual((await connection.syncPositions()).rows, [{ asset: 'EUR', total: 7 }]);
});

test('a stalled provider close cannot indefinitely block reconnect', { timeout: 1000 }, async () => {
  const connection = reader([client({ close: () => new Promise(() => undefined) }), client()], { timeoutMs: 5 });
  await connection.connect();
  await connection.reconnect();
  assert.deepEqual((await connection.syncPositions()).rows, [{ asset: 'EUR', total: 7 }]);
});

test('invalid Kraken balances fail closed rather than omitting unknown exposure', async () => {
  for (const total of [{ EUR: NaN }, { EUR: Infinity }, { EUR: undefined }]) {
    const connection = reader([client({ fetchBalance: async () => ({ total }) })]);
    await connection.connect();
    await assert.rejects(() => connection.syncPositions(), BrokerConnectionError);
  }
});

test('a failed connection audit leaves no readable closed client', async () => {
  let reads = 0;
  let closed = 0;
  const connection = reader([client({
    fetchBalance: async () => { reads += 1; return { total: { EUR: 7 } }; },
    close: async () => { closed += 1; },
  })], { audit: (event: KrakenReadonlyAuditEvent) => {
    if (event.operation === 'connect' && event.outcome === 'success') {
      throw new Error('synthetic audit outage');
    }
  } });
  await assert.rejects(connection.connect(), /Kraken provider rejected the read request/);
  await assert.rejects(connection.syncPositions(), BrokerConnectionError);
  assert.equal(reads, 0);
  assert.equal(closed, 1);
});

test('a failed older connection audit preserves a concurrently requested reconnect', async () => {
  let replacement: Promise<void> | undefined;
  let failAudit = true;
  let newClientClosed = 0;
  const connection: KrakenReadonlyConnector = reader([client(), client({ close: async () => { newClientClosed += 1; } })], {
    audit: (event: KrakenReadonlyAuditEvent) => {
      if (failAudit && event.operation === 'connect' && event.outcome === 'success') {
        failAudit = false;
        replacement = connection.reconnect();
        throw new Error('synthetic audit outage');
      }
    },
  });
  await assert.rejects(connection.connect(), /Kraken provider rejected the read request/);
  assert.ok(replacement);
  await replacement;
  assert.equal(newClientClosed, 0);
  assert.deepEqual((await connection.syncPositions()).rows, [{ asset: 'EUR', total: 7 }]);
});

test('connection audit failure cleanup is bounded and allows an explicit reconnect', { timeout: 1000 }, async () => {
  let failAudit = true;
  const connection = reader([client({ close: () => new Promise(() => undefined) }), client()], {
    timeoutMs: 5,
    audit: (event: KrakenReadonlyAuditEvent) => {
      if (failAudit && event.operation === 'connect' && event.outcome === 'success') {
        failAudit = false;
        throw new Error('synthetic audit outage');
      }
    },
  });
  await assert.rejects(connection.connect(), /Kraken provider rejected the read request/);
  await assert.rejects(connection.syncPositions(), BrokerConnectionError);
  await connection.reconnect();
  assert.deepEqual((await connection.syncPositions()).rows, [{ asset: 'EUR', total: 7 }]);
});

for (const operation of ['positions', 'open_orders', 'closed_orders', 'trade_history'] as const) {
  test(`invalid ${operation} data records failure without a false success or provider retry`, async () => {
    let calls = 0;
    const events: KrakenReadonlyAuditEvent[] = [];
    const connection = reader([client({
      fetchBalance: async () => { calls += 1; return { total: { EUR: NaN } }; },
      fetchOpenOrders: async () => { calls += 1; return [{ id: 'invalid' }]; },
      fetchClosedOrders: async () => { calls += 1; return [{ id: 'invalid' }]; },
      fetchMyTrades: async () => { calls += 1; return [{ id: 'invalid' }]; },
    })], { audit: (event: KrakenReadonlyAuditEvent) => events.push(event) });
    await connection.connect();
    const pending = operation === 'positions' ? connection.syncPositions()
      : operation === 'trade_history' ? connection.syncHistory()
        : connection.syncOrders(operation === 'open_orders' ? 'open' : 'closed');
    await assert.rejects(pending, BrokerConnectionError);
    assert.equal(calls, 1);
    assert.deepEqual(events.filter((event) => event.operation === operation)
      .map(({ outcome, code }) => ({ outcome, code })), [
      { outcome: 'failure', code: 'BROKER_CONNECTION' },
    ]);
  });
}
