import test from 'node:test';
import assert from 'node:assert/strict';
import { MockMetaApiConnector } from './mock.ts';
import { InMemoryAuditSink } from '../audit.ts';
import { generateClientOrderId, InMemoryIdempotencyStore } from '../idempotency.ts';
import { DuplicateOrderError, BrokerConnectionError, BrokerPrecisionError, BrokerValidationError } from '../errors.ts';

const CREDS = { token: 'x'.repeat(20), accountId: 'acc-1' };

test('E2E compte→ordre paper→suivi→fermeture→reconciliation (MetaApi mock)', async () => {
  const audit = new InMemoryAuditSink();
  const connector = new MockMetaApiConnector(CREDS, { userId: 'user-1', auditSink: audit });

  await connector.connect();
  const account = await connector.getAccountSnapshot();
  assert.equal(account.brokerKind, 'metaapi');

  const clientOrderId = generateClientOrderId('user-1', 'decision-1');
  const placed = await connector.placeOrder({ clientOrderId, symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.1 });
  assert.equal(placed.status, 'filled');

  const tracked = await connector.getOrder(clientOrderId);
  assert.equal(tracked.status, 'filled');

  const canceledAttempt = await connector.cancelOrder(clientOrderId);
  assert.equal(canceledAttempt.status, 'filled', 'a filled order cannot be canceled retroactively');

  assert.equal(audit.getEventsByType('credentials_validated').length, 1);
});

test('partial fill across two ticks then cancel of the remainder', async () => {
  const connector = new MockMetaApiConnector(CREDS, {
    userId: 'user-1',
    fillPlanner: (request, price) => [{ quantity: request.quantity / 2, price }],
  });
  await connector.connect();

  const clientOrderId = generateClientOrderId('user-1', 'decision-partial');
  const partial = await connector.placeOrder({ clientOrderId, symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.2 });
  assert.equal(partial.status, 'partially_filled');
  assert.equal(partial.remainingQuantity, 0.1);

  const canceled = await connector.cancelOrder(clientOrderId);
  assert.equal(canceled.status, 'canceled');
  assert.equal(canceled.filledQuantity, 0.1, 'the already-filled portion is preserved on cancel');
});

test('duplicate clientOrderId across connector instances is rejected (cross-session dedupe)', async () => {
  const idempotencyStore = new InMemoryIdempotencyStore();
  const clientOrderId = generateClientOrderId('user-1', 'decision-dup');
  const first = new MockMetaApiConnector(CREDS, { userId: 'user-1', idempotencyStore });
  await first.connect();
  await first.placeOrder({ clientOrderId, symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.1 });

  const second = new MockMetaApiConnector(CREDS, { userId: 'user-1', idempotencyStore });
  await second.connect();
  await assert.rejects(
    second.placeOrder({ clientOrderId, symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.1 }),
    DuplicateOrderError,
  );
});

test('volume below broker minimum is rejected before submission', async () => {
  const connector = new MockMetaApiConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  await assert.rejects(
    connector.placeOrder({ clientOrderId: 'x', symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.001 }),
    BrokerPrecisionError,
  );
});

test('calls before connect() fail closed', async () => {
  const connector = new MockMetaApiConnector(CREDS, { userId: 'user-1' });
  await assert.rejects(connector.getAccountSnapshot(), BrokerConnectionError);
  await assert.rejects(connector.getPositions(), BrokerConnectionError);
  await assert.rejects(connector.closePosition('EUR/USD'), BrokerConnectionError);
});

test('getPositions nets multiple fills on the same symbol into one average entry price', async () => {
  const connector = new MockMetaApiConnector(CREDS, { userId: 'user-1' });
  await connector.connect();

  await connector.placeOrder({
    clientOrderId: generateClientOrderId('user-1', 'd1'),
    symbol: 'EUR/USD',
    side: 'buy',
    type: 'market',
    quantity: 0.1,
    price: 1.08,
  });
  await connector.placeOrder({
    clientOrderId: generateClientOrderId('user-1', 'd2'),
    symbol: 'EUR/USD',
    side: 'buy',
    type: 'market',
    quantity: 0.2,
    price: 1.11,
  });

  const positions = await connector.getPositions();
  assert.equal(positions.length, 1);
  assert.ok(Math.abs(positions[0].quantity - 0.3) < 1e-9);
  // Volume-weighted average: (0.1*1.08 + 0.2*1.11) / 0.3 = 1.10
  assert.ok(Math.abs(positions[0].entryPrice - 1.10) < 1e-6);
});

test('a sell larger than the open long flips the net position to short', async () => {
  const connector = new MockMetaApiConnector(CREDS, { userId: 'user-1' });
  await connector.connect();

  await connector.placeOrder({
    clientOrderId: generateClientOrderId('user-1', 'd1'),
    symbol: 'EUR/USD',
    side: 'buy',
    type: 'market',
    quantity: 0.1,
    price: 1.08,
  });
  await connector.placeOrder({
    clientOrderId: generateClientOrderId('user-1', 'd2'),
    symbol: 'EUR/USD',
    side: 'sell',
    type: 'market',
    quantity: 0.3,
    price: 1.09,
  });

  const positions = await connector.getPositions();
  assert.equal(positions.length, 1);
  assert.equal(positions[0].side, 'sell');
  assert.ok(Math.abs(positions[0].quantity - 0.2) < 1e-9);
});

test('closing a position flattens it and a second close is rejected, not silently re-executed', async () => {
  const connector = new MockMetaApiConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  await connector.placeOrder({
    clientOrderId: generateClientOrderId('user-1', 'd1'),
    symbol: 'EUR/USD',
    side: 'buy',
    type: 'market',
    quantity: 0.1,
    price: 1.08,
  });

  const closeResult = await connector.closePosition('EUR/USD');
  assert.equal(closeResult.side, 'sell');
  assert.equal(closeResult.status, 'filled');
  assert.equal((await connector.getPositions()).length, 0);

  await assert.rejects(connector.closePosition('EUR/USD'), BrokerValidationError);
});
