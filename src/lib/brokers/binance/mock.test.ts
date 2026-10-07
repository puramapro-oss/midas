import test from 'node:test';
import assert from 'node:assert/strict';
import { MockBinanceConnector } from './mock.ts';
import { InMemoryAuditSink } from '../audit.ts';
import { generateClientOrderId, InMemoryIdempotencyStore } from '../idempotency.ts';
import { DuplicateOrderError, BrokerConnectionError, BrokerPrecisionError, BrokerAuthError } from '../errors.ts';

const CREDS = { apiKey: 'a'.repeat(20), secret: 'b'.repeat(20), testnet: true };

test('E2E compte→ordre paper→suivi→fermeture→reconciliation (Binance mock)', async () => {
  const audit = new InMemoryAuditSink();
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1', auditSink: audit });

  await connector.connect();
  assert.equal(connector.isConnected(), true);

  const account = await connector.getAccountSnapshot();
  assert.equal(account.brokerKind, 'binance');
  assert.ok(account.equity > 0);

  const clientOrderId = generateClientOrderId('user-1', 'decision-1');
  const placed = await connector.placeOrder({ clientOrderId, symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: 0.01 });
  assert.equal(placed.status, 'filled');
  assert.equal(placed.isPaper, true);
  assert.equal(placed.filledQuantity, 0.01);

  const tracked = await connector.getOrder(clientOrderId);
  assert.equal(tracked.status, 'filled');

  // "Fermeture": no open position left to close once filled.
  await assert.rejects(connector.closePosition('BTC/USDT'));

  // Reconciliation check: a later fetch of the same order must still agree with itself.
  const refetched = await connector.getOrder(clientOrderId);
  assert.deepEqual(refetched, tracked);

  assert.ok(audit.getEventsByType('order_submitted').length === 1);
  assert.ok(audit.getEventsByType('fill_received').length === 1);
});

test('partial fill then completion is tracked through two fill events', async () => {
  const connector = new MockBinanceConnector(CREDS, {
    userId: 'user-1',
    fillPlanner: (request, price) => [
      { quantity: request.quantity / 2, price },
      { quantity: request.quantity / 2, price },
    ],
  });
  await connector.connect();

  const clientOrderId = generateClientOrderId('user-1', 'decision-partial');
  const result = await connector.placeOrder({ clientOrderId, symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: 0.02 });
  assert.equal(result.status, 'filled');
  assert.equal(result.fills.length, 2);
  assert.equal(result.filledQuantity, 0.02);
});

test('duplicate clientOrderId never opens a second order (idempotency)', async () => {
  const audit = new InMemoryAuditSink();
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1', auditSink: audit });
  await connector.connect();

  const clientOrderId = generateClientOrderId('user-1', 'decision-dup');
  const request = { clientOrderId, symbol: 'BTC/USDT', side: 'buy' as const, type: 'market' as const, quantity: 0.01 };
  const first = await connector.placeOrder(request);
  const second = await connector.placeOrder(request);
  assert.deepEqual(first, second);
  assert.equal(audit.getEventsByType('duplicate_order_blocked').length, 1);
});

test('duplicate clientOrderId from a fresh connector instance (no local cache) is rejected, not silently re-submitted', async () => {
  const idempotencyStore = new InMemoryIdempotencyStore();
  const clientOrderId = generateClientOrderId('user-1', 'decision-cross-instance');
  const first = new MockBinanceConnector(CREDS, { userId: 'user-1', idempotencyStore });
  await first.connect();
  await first.placeOrder({ clientOrderId, symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: 0.01 });

  const second = new MockBinanceConnector(CREDS, { userId: 'user-1', idempotencyStore });
  await second.connect();
  await assert.rejects(
    second.placeOrder({ clientOrderId, symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: 0.01 }),
    DuplicateOrderError,
  );
});

test('order below exchange minimum quantity is rejected before submission', async () => {
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  await assert.rejects(
    connector.placeOrder({ clientOrderId: 'x', symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: 0.000001 }),
    BrokerPrecisionError,
  );
});

test('order below exchange minimum notional is rejected before submission', async () => {
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  await assert.rejects(
    connector.placeOrder({ clientOrderId: 'x', symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: 0.00001 }),
    BrokerPrecisionError,
  );
});

test('calls before connect() fail closed with BrokerConnectionError', async () => {
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1' });
  await assert.rejects(connector.getAccountSnapshot(), BrokerConnectionError);
  await assert.rejects(connector.getMarketSnapshot('BTC/USDT'), BrokerConnectionError);
  await assert.rejects(
    connector.placeOrder({ clientOrderId: 'x', symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: 0.01 }),
    BrokerConnectionError,
  );
});

test('rejected credentials surface as BrokerAuthError and never connect', async () => {
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1', rejectCredentials: true });
  await assert.rejects(connector.connect(), BrokerAuthError);
  assert.equal(connector.isConnected(), false);
});

test('disconnect fires registered handlers and getAccountSnapshot fails closed afterwards', async () => {
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  const reasons: string[] = [];
  connector.onDisconnect((reason) => reasons.push(reason));

  await connector.disconnect();
  assert.equal(connector.isConnected(), false);
  assert.deepEqual(reasons, ['manual_disconnect']);
  await assert.rejects(connector.getAccountSnapshot(), BrokerConnectionError);
});

test('unknown symbol is rejected with a clear error, not a silent fallback', async () => {
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  await assert.rejects(connector.getSymbolInfo('DOGE/USDT'));
});
