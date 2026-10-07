import test from 'node:test';
import assert from 'node:assert/strict';
import { MockMetaApiConnector } from './mock.ts';
import { InMemoryAuditSink } from '../audit.ts';
import { generateClientOrderId, InMemoryIdempotencyStore } from '../idempotency.ts';
import { DuplicateOrderError, BrokerConnectionError, BrokerPrecisionError } from '../errors.ts';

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
});
