import assert from 'node:assert/strict';
import test from 'node:test';

import type { Candle } from '@/types/trading';
import { evaluateOpeningRangeBreakout, type OpeningRangeBreakoutInput } from './day-trader-v2.ts';

const MINUTE = 60_000;
const INTERVAL = 5 * MINUTE;
const START = Date.parse('2026-10-25T13:30:00.000Z');

function candle(index: number, values: Partial<Candle> = {}): Candle {
  const open = 100 + index;
  const close = open + 0.5;
  return {
    timestamp: START + index * INTERVAL,
    open,
    close,
    high: close + 0.5,
    low: open - 0.5,
    volume: 1_000,
    ...values,
  };
}

function input(candles: readonly Candle[], overrides: Partial<OpeningRangeBreakoutInput> = {}): OpeningRangeBreakoutInput {
  return {
    candles,
    sessionStartMs: START,
    asOfMs: START + 4 * INTERVAL,
    barIntervalMs: INTERVAL,
    openingRangeBars: 3,
    minVolumeRatio: 1.2,
    maxCompletedCandleAgeMs: INTERVAL,
    marketState: 'open',
    ...overrides,
  };
}

test('triggers only when the latest confirmation candle is fully closed', () => {
  const candles = [
    candle(0, { high: 101 }),
    candle(1, { high: 102 }),
    candle(2, { high: 103 }),
    candle(3, { close: 104, high: 104.5, volume: 1_500 }),
  ];
  const closed = evaluateOpeningRangeBreakout(input(candles));
  assert.equal(closed.status, 'triggered');
  assert.equal(closed.reason, 'closed_candle_breakout');
  assert.equal(closed.confirmation_candle_timestamp, START + 3 * INTERVAL);
  assert.equal(closed.analysis_only, true);
  assert.equal(closed.order_authorized, false);

  const stillForming = evaluateOpeningRangeBreakout(input(candles, { asOfMs: START + 4 * INTERVAL - 1 }));
  assert.equal(stillForming.status, 'forming');
  assert.equal(stillForming.reason, 'confirmation_candle_forming');
});

test('a wick above the range does not confirm a close breakout', () => {
  const result = evaluateOpeningRangeBreakout(input([
    candle(0, { high: 101 }), candle(1, { high: 102 }), candle(2, { high: 103 }),
    candle(3, { close: 102.9, high: 105, volume: 1_500 }),
  ]));
  assert.equal(result.status, 'waiting');
  assert.equal(result.reason, 'breakout_not_confirmed');
});

test('volume confirmation is explicit and fail-closed', () => {
  const result = evaluateOpeningRangeBreakout(input([
    candle(0, { high: 101 }), candle(1, { high: 102 }), candle(2, { high: 103 }),
    candle(3, { close: 104, high: 104.5, volume: 1_100 }),
  ]));
  assert.equal(result.status, 'waiting');
  assert.equal(result.reason, 'volume_confirmation_missing');
  assert.equal(result.volume_ratio, 1.1);
});

test('missing, duplicate, misaligned and non-finite candles are rejected', () => {
  const base = [candle(0), candle(1), candle(2), candle(3, { close: 105, high: 106 })];
  assert.equal(evaluateOpeningRangeBreakout(input(base.filter(c => c.timestamp !== START + INTERVAL))).reason, 'missing_candle');
  assert.equal(evaluateOpeningRangeBreakout(input([...base, candle(3)])).reason, 'duplicate_candle');
  assert.equal(evaluateOpeningRangeBreakout(input(base.map((c, i) => i === 2 ? { ...c, timestamp: c.timestamp + 1 } : c))).reason,
    'misaligned_candle');
  assert.equal(evaluateOpeningRangeBreakout(input(base.map((c, i) => i === 1 ? { ...c, close: Number.NaN } : c))).reason,
    'invalid_candle');
});

test('market state and stale data remain distinct and never authorize an order', () => {
  const candles = [candle(0), candle(1), candle(2), candle(3, { close: 105, high: 106, volume: 2_000 })];
  assert.deepEqual(
    ['closed', 'unknown', 'connection_error'].map(marketState => {
      const value = evaluateOpeningRangeBreakout(input(candles, { marketState: marketState as OpeningRangeBreakoutInput['marketState'] }));
      return [value.status, value.reason, value.order_authorized];
    }),
    [
      ['market_closed', 'market_closed', false],
      ['unavailable', 'market_state_unknown', false],
      ['unavailable', 'market_connection_error', false],
    ],
  );
  const stale = evaluateOpeningRangeBreakout(input(candles, {
    asOfMs: START + 10 * INTERVAL,
    maxCompletedCandleAgeMs: INTERVAL,
  }));
  assert.equal(stale.status, 'unavailable');
  assert.equal(stale.reason, 'stale_market_data');
  assert.equal(stale.order_authorized, false);
});

test('future forming data cannot alter the last closed-candle decision', () => {
  const closed = [candle(0), candle(1), candle(2), candle(3, { close: 104, high: 105, volume: 1_500 })];
  const asOfMs = START + 4 * INTERVAL + INTERVAL / 2;
  const baseline = evaluateOpeningRangeBreakout(input(closed, { asOfMs }));
  const withFutureSpike = evaluateOpeningRangeBreakout(input([
    ...closed,
    candle(4, { close: 1_000, high: 1_001, volume: 100_000 }),
  ], { asOfMs }));
  assert.deepEqual(withFutureSpike, baseline);
});

test('opening range remains unavailable until its required bars close', () => {
  const result = evaluateOpeningRangeBreakout(input([candle(0), candle(1), candle(2)], {
    asOfMs: START + 3 * INTERVAL - 1,
  }));
  assert.equal(result.status, 'forming');
  assert.equal(result.reason, 'opening_range_forming');
  assert.equal(result.order_authorized, false);
});
