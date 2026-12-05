import test from 'node:test';
import assert from 'node:assert/strict';
import { BaseStrategy, type StrategySignal } from './strategies/base-strategy.ts';
import type { Candle } from '@/types/trading';

class IndicatorFixture extends BaseStrategy {
  name = 'indicator-fixture';
  async analyze(): Promise<StrategySignal> { throw new Error('No external strategy execution'); }
  last(c: Candle[]) { return this.getLastCandle(c); }
  atr(c: Candle[], p: number) { return this.calculateATR(c, p); }
  ema(c: Candle[], p: number, field: 'close' | 'high' | 'low' | 'volume' = 'close') { return this.calculateEMA(c, p, field); }
  rsi(c: Candle[], p: number) { return this.calculateRSI(c, p); }
  bb(c: Candle[], p: number, m = 2) { return this.calculateBollingerBands(c, p, m); }
  volume(c: Candle[], p: number) { return this.calculateAverageVolume(c, p); }
  low(c: Candle[], p: number) { return this.findSwingLow(c, p); }
  high(c: Candle[], p: number) { return this.findSwingHigh(c, p); }
  fib(h: number, l: number) { return this.calculateFibonacciLevels(h, l); }
}
const fixture = new IndicatorFixture({ pair: 'BTC/USDT', timeframe: '1h', risk_per_trade: 0.02, allocated_capital: 10000 });
const bars = (values: number[]): Candle[] => values.map((close, i) => ({ timestamp: 1700000000000 + i * 3600000, open: close, close, high: close + 1, low: close - 1, volume: 10 + i }));
const normal = bars([10, 11, 12, 13, 14]);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const invalid = (change: Partial<Candle>) => [...normal.slice(0, -1), { ...normal.at(-1)!, ...change }];

test('EMA arithmetic and causal prefix are preserved', () => {
  assert.deepEqual(fixture.ema(normal, 3), [11, 12, 13]);
  assert.deepEqual(fixture.ema(normal.slice(0, 4), 3), fixture.ema(normal, 3).slice(0, -1));
});
test('ATR includes gaps and stays a simple trailing mean', () => {
  near(fixture.atr(bars([10, 20, 21]), 2), 6.5);
});
test('RSI directional and mixed moves retain the existing formula', () => {
  assert.equal(fixture.rsi(normal, 4), 100);
  assert.equal(fixture.rsi(bars([14, 13, 12, 11, 10]), 4), 0);
  near(fixture.rsi(bars([10, 12, 11]), 2), 100 - 100 / 3);
});
test('bands and swings retain valid outputs and volume accepts a short history', () => {
  const bb = fixture.bb(normal, 3);
  near(bb.middle, 13); near(bb.upper, 13 + 2 * Math.sqrt(2 / 3));
  near(bb.lower, 13 - 2 * Math.sqrt(2 / 3));
  near(fixture.volume(normal, 20), 12); near(fixture.low(normal, 2), 12); near(fixture.high(normal, 2), 15);
  near(fixture.fib(20, 10)['0.5'], 15);
});
test('zero-volume history is valid', () => { assert.equal(fixture.volume(normal.map(c => ({ ...c, volume: 0 })), 2), 0); });
test('a flat market is RSI neutral, not overbought', () => { assert.equal(fixture.rsi(bars([12, 12, 12]), 2), 50); });
for (const [label, run] of [
  ['ATR period zero', () => fixture.atr(normal, 0)],
  ['EMA period fractional', () => fixture.ema(normal, 1.5)],
  ['RSI period NaN', () => fixture.rsi(normal, NaN)],
  ['BB period negative', () => fixture.bb(normal, -1)],
  ['volume period zero', () => fixture.volume(normal, 0)],
  ['swing low zero lookback', () => fixture.low(normal, 0)],
  ['swing high fractional lookback', () => fixture.high(normal, 1.5)],
  ['BB negative multiplier', () => fixture.bb(normal, 3, -1)],
  ['empty volume', () => fixture.volume([], 2)],
  ['empty swing high', () => fixture.high([], 2)],
  ['negative volume', () => fixture.volume(invalid({ volume: -1 }), 2)],
  ['nonfinite close', () => fixture.ema(invalid({ close: Infinity }), 3)],
  ['inverted OHLC range', () => fixture.last(invalid({ low: 30 }))],
  ['sparse EMA history', () => { const c = [...normal]; delete c[1]; return fixture.ema(c, 3); }],
  ['sparse ATR history', () => { const c = [...normal]; delete c[3]; return fixture.atr(c, 2); }],
  ['inverted fibonacci bounds', () => fixture.fib(10, 20)],
  ['overflowing indicator sum', () => fixture.volume(normal.map(c => ({ ...c, volume: Number.MAX_VALUE })), 2)],
] as const) test(`rejects ${label}`, () => assert.throws(run));
