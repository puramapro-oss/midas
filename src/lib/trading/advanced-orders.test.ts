import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createScaleInPlan,
  createScaleOutPlan,
  shouldPyramid,
  calculatePyramidSize,
  calculatePyramidStopLoss,
} from './advanced-orders.ts';

/*
 * ADVANCED ORDERS — scale-in/out, pyramiding
 *
 * Pure functions; the invariants that matter are allocation math (every
 * scaling plan must always add up to 100% of the position, never more,
 * never silently less) and the fail-closed behavior on invalid input.
 */

// --- createScaleInPlan ---

test('scale-in plan percentages always sum to 100 regardless of level count', () => {
  for (const levels of [1, 2, 3, 5, 10]) {
    const plan = createScaleInPlan(100, levels, 10);
    const total = plan.orders.reduce((sum, o) => sum + o.pctOfPosition, 0);
    assert.ok(Math.abs(total - 100) < 0.1, `levels=${levels}: total was ${total}`);
  }
});

test('scale-in prices are strictly decreasing (averaging down) across levels', () => {
  const plan = createScaleInPlan(100, 5, 10);
  for (let i = 1; i < plan.orders.length; i++) {
    assert.ok(plan.orders[i].price < plan.orders[i - 1].price);
  }
});

test('scale-in fails closed on invalid input (zero/negative price, levels, or spread)', () => {
  assert.deepEqual(createScaleInPlan(0, 5, 10), { orders: [] });
  assert.deepEqual(createScaleInPlan(100, 0, 10), { orders: [] });
  assert.deepEqual(createScaleInPlan(100, 5, 0), { orders: [] });
  assert.deepEqual(createScaleInPlan(-100, 5, 10), { orders: [] });
});

test('scale-in clamps levels above 10 and spread above 20%, never throwing', () => {
  const plan = createScaleInPlan(100, 1000, 500);
  assert.equal(plan.orders.length, 10);
  const total = plan.orders.reduce((sum, o) => sum + o.pctOfPosition, 0);
  assert.ok(Math.abs(total - 100) < 0.1);
});

test('a single-level scale-in plan is one market order at the full entry price', () => {
  const plan = createScaleInPlan(100, 1, 10);
  assert.deepEqual(plan.orders, [{ price: 100, pctOfPosition: 100, type: 'limit' }]);
});

// --- createScaleOutPlan ---

test('scale-out plan percentages always sum to 100 regardless of level count', () => {
  for (const levels of [1, 2, 3, 5, 10]) {
    const plan = createScaleOutPlan(100, 20, levels);
    const total = plan.orders.reduce((sum, o) => sum + o.pctOfPosition, 0);
    assert.ok(Math.abs(total - 100) < 0.1, `levels=${levels}: total was ${total}`);
  }
});

test('scale-out prices are strictly increasing (securing profit progressively)', () => {
  const plan = createScaleOutPlan(100, 20, 5);
  for (let i = 1; i < plan.orders.length; i++) {
    assert.ok(plan.orders[i].price > plan.orders[i - 1].price);
  }
});

test('scale-out fails closed on invalid input', () => {
  assert.deepEqual(createScaleOutPlan(0, 20, 5), { orders: [] });
  assert.deepEqual(createScaleOutPlan(100, 0, 5), { orders: [] });
  assert.deepEqual(createScaleOutPlan(100, 20, 0), { orders: [] });
});

test('scale-out clamps take-profit above 100% without throwing', () => {
  const plan = createScaleOutPlan(100, 500, 3);
  const total = plan.orders.reduce((sum, o) => sum + o.pctOfPosition, 0);
  assert.ok(Math.abs(total - 100) < 0.1);
  for (const o of plan.orders) assert.ok(o.price <= 100 * 2.01);
});

// --- shouldPyramid / calculatePyramidSize ---

const PYRAMID_CONFIG = { addAtProfitPct: 2, addSizePct: 50, maxPyramids: 3, moveStopToBreakeven: true };

test('pyramiding requires an increasing profit threshold for each additional level', () => {
  assert.equal(shouldPyramid(1.9, 0, PYRAMID_CONFIG), false);
  assert.equal(shouldPyramid(2.0, 0, PYRAMID_CONFIG), true);
  assert.equal(shouldPyramid(3.9, 1, PYRAMID_CONFIG), false); // needs 4% for level 2
  assert.equal(shouldPyramid(4.0, 1, PYRAMID_CONFIG), true);
});

test('pyramiding stops once maxPyramids is reached, regardless of profit', () => {
  assert.equal(shouldPyramid(1000, 3, PYRAMID_CONFIG), false);
});

test('pyramiding is disabled (false) when thresholds are zero or negative', () => {
  assert.equal(shouldPyramid(100, 0, { ...PYRAMID_CONFIG, addAtProfitPct: 0 }), false);
  assert.equal(shouldPyramid(100, 0, { ...PYRAMID_CONFIG, addSizePct: 0 }), false);
});

test('pyramid add-size decays with each additional level and never exceeds the base', () => {
  const size1 = calculatePyramidSize(1000, 0, PYRAMID_CONFIG);
  const size2 = calculatePyramidSize(1000, 1, PYRAMID_CONFIG);
  const size3 = calculatePyramidSize(1000, 2, PYRAMID_CONFIG);
  assert.ok(size1 > size2 && size2 > size3, 'each pyramid add must be smaller than the last');
  assert.ok(size1 < 1000, 'a pyramid add can never exceed the base position size');
});

test('pyramid size fails closed at or beyond maxPyramids, and on a non-positive base', () => {
  assert.equal(calculatePyramidSize(1000, 3, PYRAMID_CONFIG), 0);
  assert.equal(calculatePyramidSize(0, 0, PYRAMID_CONFIG), 0);
  assert.equal(calculatePyramidSize(-100, 0, PYRAMID_CONFIG), 0);
});

// --- calculatePyramidStopLoss ---

test('breakeven stop loss is the size-weighted average entry across all pyramid adds', () => {
  const entries = [{ price: 100, size: 2 }, { price: 110, size: 1 }];
  const stop = calculatePyramidStopLoss(entries, PYRAMID_CONFIG);
  // (100*2 + 110*1) / 3 = 103.33...
  assert.ok(Math.abs(stop - 103.3333) < 0.001);
});

test('a single entry has no breakeven to compute: stop stays at that entry price', () => {
  const stop = calculatePyramidStopLoss([{ price: 100, size: 1 }], PYRAMID_CONFIG);
  assert.equal(stop, 100);
});

test('with moveStopToBreakeven disabled, the stop stays at the original entry', () => {
  const entries = [{ price: 100, size: 2 }, { price: 110, size: 1 }];
  const stop = calculatePyramidStopLoss(entries, { ...PYRAMID_CONFIG, moveStopToBreakeven: false });
  assert.equal(stop, 100);
});

test('an empty entries list fails closed to zero rather than throwing', () => {
  assert.equal(calculatePyramidStopLoss([], PYRAMID_CONFIG), 0);
});
