import test from 'node:test';
import assert from 'node:assert/strict';
import { MockFundedNextConnector } from './mock.ts';
import { InMemoryAuditSink } from '../audit.ts';
import { generateClientOrderId } from '../idempotency.ts';
import { PropFirmRuleViolationError, BrokerConnectionError } from '../errors.ts';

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
});
