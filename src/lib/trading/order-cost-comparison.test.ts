import assert from 'node:assert/strict';
import test from 'node:test';
import { compareOrderCost, previewOrderCost, type CostQuote } from './order-cost-comparison.ts';

const quote: CostQuote = { ask: '100.10', bid: '99.90', commission: '0', fees: '1' };

test('compares the cash flows of opposite orders without adding spread twice', () => {
  assert.deepEqual(compareOrderCost('1', quote), { purchase: 10110, sale: 9890, roundTrip: 220, spread: 20 });
  assert.deepEqual(compareOrderCost('1', { ask: '100,30', bid: '99,70', commission: '0,10', fees: '0' }),
    { purchase: 10040, sale: 9960, roundTrip: 80, spread: 60 });
});

test('commissions apply to the executed amount and fixed fees only once per order', () => {
  assert.deepEqual(compareOrderCost('2.5', { ask: '20', bid: '18', commission: '2', fees: '1',
    saleCharges: { commission: '1', fees: '2' } }),
    { purchase: 5200, sale: 4255, roundTrip: 945, spread: 500 });
});

test('preserves crypto precision and rounds each final cash flow to the cent', () => {
  assert.deepEqual(compareOrderCost(',00000001', { ask: '1000000', bid: '500000', commission: '0', fees: '0' }),
    { purchase: 1, sale: 1, roundTrip: 0, spread: 0 });
  assert.deepEqual(compareOrderCost('1', { ask: '1.005', bid: '1.005', commission: '0', fees: '0' }),
    { purchase: 101, sale: 101, roundTrip: 0, spread: 0 });
});

test('represents a sale with fees higher than its proceeds, including a negative half cent', () => {
  assert.deepEqual(compareOrderCost('.5', { ask: '1', bid: '1', commission: '0', fees: '0.505' }),
    { purchase: 101, sale: -1, roundTrip: 102, spread: 0 });
});

test('rejects incomplete, crossed, malformed, excessive or negative inputs', () => {
  for (const units of ['0', '', 'Infinity', '0.000000001', '1e3', '-1', '1 2']) {
    assert.ok(compareOrderCost(units, quote).error);
  }
  for (const changes of [{ ask: '0' }, { bid: '100.11' }, { ask: '' }, { fees: '-0.01' },
    { commission: '100.1' }, { saleCharges: { commission: '0', fees: '' } },
    { ask: '999999999999', bid: '999999999999' }]) {
    assert.ok(compareOrderCost('2', { ...quote, ...changes }).error);
  }
});

test('previews one side without demanding the other price or its fees', () => {
  const oneSide = { ask: '1,10', bid: '', commission: '0.5', fees: '1', saleCharges: { commission: '', fees: '' } };
  assert.deepEqual(previewOrderCost('100', oneSide, 'buy'), { gross: 11000, totalFees: 155, net: 11155 });
  assert.ok(previewOrderCost('100', oneSide, 'sell').error);
  assert.deepEqual(previewOrderCost('100', { ...oneSide, ask: '', bid: '1,09', commission: '',
    saleCharges: { commission: '1', fees: '2' } }, 'sell'), { gross: 10900, totalFees: 309, net: 10591 });
});

test('rounded ticket amounts reconcile for both directions and reject invalid or excessive inputs', () => {
  const costs = { ask: '1.005', bid: '1.005', commission: '0', fees: '.005' };
  assert.deepEqual(previewOrderCost('1', costs, 'buy'), { gross: 101, totalFees: 0, net: 101 });
  assert.deepEqual(previewOrderCost('1', costs, 'sell'), { gross: 101, totalFees: 1, net: 100 });
  assert.deepEqual(previewOrderCost('1', { ...costs, fees: '2' }, 'sell'), { gross: 101, totalFees: 201, net: -100 });
  for (const quantity of ['0', '-1', 'Infinity', '.000000001']) assert.ok(previewOrderCost(quantity, costs, 'buy').error);
  assert.ok(previewOrderCost('999999999999', { ...costs, ask: '999999999999' }, 'buy').error);
});

test('rejects invalid runtime order sides instead of treating them as sales', () => {
  for (const side of ['SELL', '', null, undefined, 0, 'hold']) {
    assert.ok(previewOrderCost('1', quote, side as never).error);
  }
});

test('rejects non-string quantities without throwing', () => {
  for (const units of [null, undefined, 1, {}, [], true]) {
    assert.ok(previewOrderCost(units as never, quote, 'buy').error);
  }
});

test('rejects missing and malformed quote objects without throwing', () => {
  for (const malformed of [null, undefined, 1, [], {}, 'quote']) {
    assert.ok(compareOrderCost('1', malformed as never).error);
  }
});

test('rejects non-string quote values instead of coercing or throwing', () => {
  for (const field of ['ask', 'bid', 'commission', 'fees'] as const) {
    for (const malformed of [undefined, null, 0, {}, [], false]) {
      assert.ok(compareOrderCost('1', { ...quote, [field]: malformed } as unknown as CostQuote).error);
    }
  }
});

test('rejects an explicitly malformed sell fee override rather than falling back to buy fees', () => {
  for (const saleCharges of [null, 0, false, [], '', {}, { commission: '0' }]) {
    assert.ok(previewOrderCost('1', { ...quote, saleCharges } as unknown as CostQuote, 'sell').error);
  }
});

test('does not require a valid unused sell override when previewing a purchase', () => {
  assert.deepEqual(previewOrderCost('1', { ...quote, saleCharges: null } as never, 'buy'),
    { gross: 10010, totalFees: 100, net: 10110 });
});

test('preserves fallback when sell override is absent and explicit zero charges are valid', () => {
  assert.deepEqual(previewOrderCost('1', quote, 'sell'), { gross: 9990, totalFees: 100, net: 9890 });
  assert.deepEqual(previewOrderCost('1', { ...quote, saleCharges: { commission: '0', fees: '0' } }, 'sell'),
    { gross: 9990, totalFees: 0, net: 9990 });
});

test('maintains exact cent reconciliation across deterministic fractional inputs', () => {
  for (let i = 1; i <= 500; i++) {
    const units = (i / 317).toFixed(8);
    const ask = (10 + i / 117).toFixed(8);
    const bid = (10 + (i - 1) / 117).toFixed(8);
    const q = { ask, bid, commission: (i / 133).toFixed(8), fees: (i / 791).toFixed(8) };
    const buy = previewOrderCost(units, q, 'buy');
    const sell = previewOrderCost(units, q, 'sell');
    const combined = compareOrderCost(units, q);
    assert.equal(buy.error, undefined); assert.equal(sell.error, undefined); assert.equal(combined.error, undefined);
    if (buy.error !== undefined || sell.error !== undefined || combined.error !== undefined) throw new Error('unexpected error');
    assert.equal(buy.net, buy.gross + buy.totalFees);
    assert.equal(sell.net, sell.gross - sell.totalFees);
    assert.equal(combined.roundTrip, buy.net - sell.net);
    assert.ok(combined.roundTrip >= 0);
  }
});
