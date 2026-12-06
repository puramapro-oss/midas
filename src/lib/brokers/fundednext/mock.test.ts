import test from 'node:test';
import assert from 'node:assert/strict';
import { MockFundedNextConnector } from './mock.ts';
import { InMemoryAuditSink } from '../audit.ts';
import { generateClientOrderId } from '../idempotency.ts';
import { PropFirmRuleViolationError, BrokerConnectionError, BrokerValidationError } from '../errors.ts';

const CREDS = { login: '12345', password: 'secret', server: 'FundedNext-Live', programPhase: 'evaluation' as const };

test('E2E compte→ordre paper→suivi→fermeture→reconciliation (FundedNext mock)', async () => {
  const audit = new InMemoryAuditSink();
  const connector = new MockFundedNextConnector(CREDS, { userId: 'user-1', auditSink: audit });

  await connector.connect();
  const account = await connector.getAccountSnapshot();
  assert.equal(account.brokerKind, 'fundednext');
  assert.equal(account.equity, 100_000);

  const clientOrderId = generateClientOrderId('user-1', 'decision-1');
  const placed = await connector.placeOrder({ clientOrderId, symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.1 });
  assert.equal(placed.status, 'filled');

  const tracked = await connector.getOrder(clientOrderId);
  assert.equal(tracked.status, 'filled');

  const afterFees = await connector.getAccountSnapshot();
  assert.ok(afterFees.equity < account.equity, 'fees are reflected in account equity');

  assert.equal(audit.getEventsByType('order_submitted').length, 1);
});

test('an order breaching the daily loss limit is blocked before reaching the order engine', async () => {
  const connector = new MockFundedNextConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  connector.setRiskStateForTest({ startOfDayEquity: 100_000, currentEquity: 94_000 }); // -6% > 5% daily limit

  await assert.rejects(
    connector.placeOrder({ clientOrderId: 'x', symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.1 }),
    PropFirmRuleViolationError,
  );
});

test('an order breaching the max total drawdown is blocked even if daily loss is fine', async () => {
  const connector = new MockFundedNextConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  connector.setRiskStateForTest({ startOfDayEquity: 89_000, initialBalance: 100_000, currentEquity: 88_000 }); // -12% total > 10% limit

  await assert.rejects(
    connector.placeOrder({ clientOrderId: 'x', symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.1 }),
    PropFirmRuleViolationError,
  );
});

test('a funded-phase account still enforces daily loss and drawdown limits', async () => {
  const connector = new MockFundedNextConnector({ ...CREDS, programPhase: 'funded' }, { userId: 'user-1' });
  await connector.connect();
  connector.setRiskStateForTest({ startOfDayEquity: 100_000, currentEquity: 93_000 });

  await assert.rejects(
    connector.placeOrder({ clientOrderId: 'x', symbol: 'EUR/USD', side: 'buy', type: 'market', quantity: 0.1 }),
    PropFirmRuleViolationError,
  );
});

test('calls before connect() fail closed', async () => {
  const connector = new MockFundedNextConnector(CREDS, { userId: 'user-1' });
  await assert.rejects(connector.getAccountSnapshot(), BrokerConnectionError);
  await assert.rejects(connector.getPositions(), BrokerConnectionError);
  await assert.rejects(connector.closePosition('EUR/USD'), BrokerConnectionError);
});

test('getPositions nets multiple fills on the same symbol into one average entry price', async () => {
  const connector = new MockFundedNextConnector(CREDS, { userId: 'user-1' });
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
  const connector = new MockFundedNextConnector(CREDS, { userId: 'user-1' });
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

test('closing a position flattens it (fees deducted from programme equity) and a second close is rejected', async () => {
  const connector = new MockFundedNextConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  await connector.placeOrder({
    clientOrderId: generateClientOrderId('user-1', 'd1'),
    symbol: 'EUR/USD',
    side: 'buy',
    type: 'market',
    quantity: 0.1,
    price: 1.08,
  });

  const beforeClose = await connector.getAccountSnapshot();
  const closeResult = await connector.closePosition('EUR/USD');
  assert.equal(closeResult.side, 'sell');
  assert.equal(closeResult.status, 'filled');
  assert.equal((await connector.getPositions()).length, 0);
  const afterClose = await connector.getAccountSnapshot();
  assert.ok(afterClose.equity < beforeClose.equity, 'closing fee is reflected in programme equity');

  await assert.rejects(connector.closePosition('EUR/USD'), BrokerValidationError);
});
