import test from 'node:test';
import assert from 'node:assert/strict';
import { sevenDayChange } from './onchain-agent-signals';

const day = 86400_000;
const midnight = Date.UTC(2026, 9, 16);
const now = midnight + 19 * 3600_000;
const amount = (row: Record<string, unknown>) => row.totalLiquidityUSD;
function daily() {
  return Array.from({ length: 8 }, (_, i) => ({ date: (midnight - (7 - i) * day) / 1000, totalLiquidityUSD: 100 + i * 10 }));
}
test('an intraday tail cannot hide the actual, complete seven-day daily observation', t => {
  t.mock.method(Date, 'now', () => now);
  const data = [...daily(), { date: (now - 2 * 3600_000) / 1000, totalLiquidityUSD: 999 }];
  const result = sevenDayChange(data, amount);
  assert.equal(result?.delta_pct, 70);
  assert.equal(result?.observed_at, new Date(midnight).toISOString());
  assert.equal(result?.period_start, new Date(midnight - 7 * day).toISOString());
  assert.equal(result?.last, 170);
});
test('an exact intraday seven-day pair remains the latest observation', t => {
  t.mock.method(Date, 'now', () => now);
  const data = daily().map(p => ({ ...p, date: p.date + 3600 }));
  assert.equal(sevenDayChange(data, amount)?.observed_at, new Date(midnight + 3600_000).toISOString());
});
test('the daily selection cannot conceal stale data, missing references, corruption or future points', t => {
  t.mock.method(Date, 'now', () => now);
  const data = [...daily(), { date: (now - 2 * 3600_000) / 1000, totalLiquidityUSD: 999 }];
  for (const invalid of [data.slice(1), data.map(p => ({ ...p, date: p.date - 2 * day / 1000 })),
    [...data, { date: now / 1000 + 1, totalLiquidityUSD: 170 }], [...data, data[0]],
    data.map((p, i) => i === 2 ? { ...p, totalLiquidityUSD: NaN } : p),
    data.map((p, i) => i === 0 ? { ...p, totalLiquidityUSD: 0 } : p)]) {
    assert.equal(sevenDayChange(invalid, amount), null);
  }
});
