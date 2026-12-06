import test from 'node:test';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { committedSource } from './committed-source.mjs';

const subject = committedSource('src/lib/brokers/reconciliation.ts');
console.log(`QA_SUBJECT ${subject.sha} ${subject.subject} ${subject.blob}`);
// The inspected subject is pure and its only import is a type. Refuse a future
// runtime dependency rather than silently importing a provider or another WIP.
const source = stripTypeScriptTypes(subject.source);
assert.doesNotMatch(source, /\b(?:import\s|import\s*\(|require\s*\()/);
const { reconcileOrder } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

function order(status, updatedAt, filledQuantity = 1) {
  return {
    clientOrderId: 'MIDAS-QA-SYNTHETIC', brokerOrderId: null,
    symbol: 'BTC/USDT', side: 'buy', type: 'market',
    status, requestedQuantity: 1, filledQuantity, remainingQuantity: 1 - filledQuantity,
    averagePrice: null, fills: [], fees: 0, isPaper: true, updatedAt,
  };
}

test('newer cancellation cannot silently replace confirmed filled state', () => {
  assert.equal(reconcileOrder(order('filled', 100), order('canceled', 200)).action, 'alert_mismatch');
});

test('late cancellation cannot replace a more recent filled state', () => {
  assert.equal(reconcileOrder(order('filled', 200), order('canceled', 100)).action, 'alert_mismatch');
});

test('late filled result cannot silently replace a newer terminal cancellation', () => {
  assert.equal(reconcileOrder(order('canceled', 200), order('filled', 100)).action, 'alert_mismatch');
});

test('stale partial fill cannot advance a more recently observed order', () => {
  assert.equal(reconcileOrder(order('submitted', 200, 0), order('partially_filled', 100, 0.5)).action, 'alert_mismatch');
});

test('identical confirmed terminal observations remain a no-op', () => {
  assert.equal(reconcileOrder(order('filled', 200), order('filled', 200)).action, 'no_op');
});

test('a newer consistent fill can advance a submitted order', () => {
  assert.equal(reconcileOrder(order('submitted', 100, 0), order('filled', 200)).action, 'mark_filled');
});
