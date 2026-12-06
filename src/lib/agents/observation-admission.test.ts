import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from './types';
import { analyzeTechnical } from './technical-agent';
import { analyzePatterns } from './pattern-agent';
import { admitObservations, calculateCompositeScore } from '../ai/scoring';

const now = Date.UTC(2026, 9, 16, 18, 20);
const hour = 3_600_000;
function recentCandles(): Candle[] {
  const end = Math.floor(now / hour) * hour;
  return Array.from({ length: 250 }, (_, i) => {
    const open = 100 + i * 0.1 + Math.sin(i / 3);
    const close = open + Math.sin(i) * 0.2;
    return { timestamp: end - (250 - i) * hour, open, close,
      high: Math.max(open, close) + 0.5, low: Math.min(open, close) - 0.5, volume: 100 + i };
  });
}

test('computed technical and pattern observations reach scoring only with valid recent closed candles', async t => {
  t.mock.method(Date, 'now', () => now);
  const results = await Promise.all([analyzeTechnical('BTC/USDT', recentCandles()), analyzePatterns('BTC/USDT', recentCandles())]);
  assert.deepEqual(admitObservations(results).map(r => r.agent_name), ['pattern', 'technical']);
  assert.equal(calculateCompositeScore(results).available, true);
  for (const result of results) {
    assert.equal(result.data.available, true);
    assert.equal(result.data.timestamp_basis, 'open');
    assert.equal(result.data.completion_verified, false);
  }
});

for (const [name, corrupt] of Object.entries({
  stale: (c: Candle[]) => c.map(x => ({ ...x, timestamp: x.timestamp - 2 * hour })),
  future_or_unclosed: (c: Candle[]) => c.map(x => ({ ...x, timestamp: x.timestamp + hour })),
  gap: (c: Candle[]) => { c[100].timestamp += hour; return c; },
  malformed_ohlc: (c: Candle[]) => { c[100].high = c[100].low - 1; return c; },
  nonfinite: (c: Candle[]) => { c[100].close = NaN; return c; },
  negative_volume: (c: Candle[]) => { c[100].volume = -1; return c; },
  unordered: (c: Candle[]) => c.reverse(),
})) {
  test(`invalid ${name} observations never reach composite or confluence`, async t => {
    t.mock.method(Date, 'now', () => now);
    const candles = corrupt(recentCandles());
    const results = await Promise.all([analyzeTechnical('BTC/USDT', candles), analyzePatterns('BTC/USDT', candles)]);
    assert.equal(admitObservations(results).length, 0);
    for (const result of results) {
      assert.equal(result.data.available, false);
      assert.equal(typeof result.data.unavailable_reason, 'string');
    }
  });
}
