import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileOrder, reconcilePositions } from './reconciliation.ts';
import type { OrderResult, Position } from './types.ts';

function order(overrides: Partial<OrderResult> = {}): OrderResult {
  return {
    clientOrderId: 'MIDAS-1',
    brokerOrderId: null,
    symbol: 'BTC/USDT',
    side: 'buy',
    type: 'market',
    status: 'submitted',
    requestedQuantity: 1,
    filledQuantity: 0,
    remainingQuantity: 1,
    averagePrice: null,
    fills: [],
    fees: 0,
    isPaper: true,
    updatedAt: 0,
    ...overrides,
  };
}

test('identical local and remote order is a no_op', () => {
  const local = order({ status: 'submitted' });
  const remote = order({ status: 'submitted' });
  assert.equal(reconcileOrder(local, remote).action, 'no_op');
});

test('remote reporting a new partial fill triggers update_fills', () => {
  const local = order({ status: 'submitted', filledQuantity: 0 });
  const remote = order({ status: 'partially_filled', filledQuantity: 0.4 });
  const result = reconcileOrder(local, remote);
  assert.equal(result.action, 'update_fills');
  assert.equal(result.filledQuantityDelta, 0.4);
});

test('remote reporting fully filled triggers mark_filled', () => {
  const local = order({ status: 'partially_filled', filledQuantity: 0.4 });
  const remote = order({ status: 'filled', filledQuantity: 1 });
  assert.equal(reconcileOrder(local, remote).action, 'mark_filled');
});

test('remote reporting canceled/rejected/expired triggers mark_canceled', () => {
  const local = order({ status: 'submitted' });
  for (const status of ['canceled', 'rejected', 'expired'] as const) {
    const remote = order({ status });
    assert.equal(reconcileOrder(local, remote).action, 'mark_canceled');
  }
});

test('remote regressing to an earlier status never trusted silently', () => {
  const local = order({ status: 'filled', filledQuantity: 1 });
  const remote = order({ status: 'submitted', filledQuantity: 0 });
  assert.equal(reconcileOrder(local, remote).action, 'alert_mismatch');
});

test('reconcileOrder refuses to compare orders with different clientOrderId', () => {
  const local = order({ clientOrderId: 'MIDAS-1' });
  const remote = order({ clientOrderId: 'MIDAS-2' });
  assert.throws(() => reconcileOrder(local, remote), /different clientOrderId/);
});

function position(overrides: Partial<Position> = {}): Position {
  return { symbol: 'BTC/USDT', side: 'buy', quantity: 1, entryPrice: 100, unrealizedPnl: 0, ...overrides };
}

test('reconcilePositions reports no mismatch when quantities agree', () => {
  assert.deepEqual(reconcilePositions([position()], [position()]), []);
});

test('reconcilePositions reports a mismatch when quantities disagree', () => {
  const mismatches = reconcilePositions([position({ quantity: 1 })], [position({ quantity: 0.5 })]);
  assert.equal(mismatches.length, 1);
  assert.equal(mismatches[0].delta, -0.5);
});

test('reconcilePositions reports a phantom remote position absent locally', () => {
  const mismatches = reconcilePositions([], [position({ symbol: 'ETH/USDT', quantity: 2 })]);
  assert.equal(mismatches.length, 1);
  assert.equal(mismatches[0].symbol, 'ETH/USDT');
  assert.equal(mismatches[0].localQuantity, 0);
});
