import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSummary } from './backtest-stats.ts';
import type { BacktestTrade } from '@/types/trading';

const day = 86400000;
const metrics = { initialCapital: 100, peakEquity: 110, maxDrawdown: 11, maxDrawdownPct: 10,
  maxConsecutiveWins: 1, maxConsecutiveLosses: 1, totalFees: 0 };
const curve = (step = day) => [100, 110, 99, 108.9].map((value, i) => ({ value, timestamp: i * step }));
const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('Sharpe and Sortino use equal-duration portfolio returns, including all downside observations', () => {
  const summary = buildSummary([], metrics, curve(), day);
  near(summary.sharpe_ratio, Math.sqrt(365) / Math.sqrt(12));
  near(summary.sortino_ratio, Math.sqrt(365) / Math.sqrt(3));
  assert.equal(summary.metric_basis.sample_count, 3);
  assert.equal(summary.metric_basis.risk_free_rate_annual, 0);
  assert.ok(summary.metric_warnings.includes('short_history_less_than_30_days'));
});

test('Calmar uses geometric annual return over the actual duration', () => {
  const step = 2 * 365 * day / 3;
  const summary = buildSummary([], metrics, curve(step), step);
  near(summary.annualized_return_pct, (Math.sqrt(1.089) - 1) * 100);
  near(summary.calmar_ratio, (Math.sqrt(1.089) - 1) / 0.1);
});

test('undefined ratios remain null instead of fabricated zero or 999', () => {
  const trades = [{ pnl: 10, pnl_pct: 10, entry_date: '2026-01-01', exit_date: '2026-01-02' }] as BacktestTrade[];
  const summary = buildSummary(trades, { ...metrics, maxDrawdown: 0, maxDrawdownPct: 0 },
    [100, 100, 100].map((value, i) => ({ value, timestamp: i * day })), day);
  for (const key of ['sharpe_ratio', 'sortino_ratio', 'profit_factor', 'calmar_ratio', 'recovery_factor'] as const) assert.equal(summary[key], null, key);
  assert.ok(!JSON.stringify(summary).includes('999'));
});

test('flat trades are not losses, and profit factor divides total gains by total losses', () => {
  const trades = [10, 20, -5, 0].map(pnl => ({ pnl, pnl_pct: pnl, entry_date: '2026-01-01', exit_date: '2026-01-02' })) as BacktestTrade[];
  const summary = buildSummary(trades, metrics, curve(), day);
  assert.equal(summary.profit_factor, 6);
  assert.equal(summary.losing_trades, 1);
  assert.equal(summary.breakeven_trades, 1);
});

test('irregular, insolvent or invalid equity cannot produce risk-adjusted ratios', () => {
  for (const data of [[...curve().slice(0, 2), { timestamp: 3 * day, value: 99 }],
    [{ timestamp: 0, value: 100 }, { timestamp: day, value: 0 }, { timestamp: 2 * day, value: 100 }],
    [{ timestamp: 0, value: 100 }, { timestamp: day, value: NaN }]]) {
    const summary = buildSummary([], metrics, data, day);
    assert.equal(summary.sharpe_ratio, null);
    assert.equal(summary.sortino_ratio, null);
    assert.equal(summary.calmar_ratio, null);
    assert.ok(summary.metric_warnings.includes('invalid_or_irregular_equity'));
  }
});

// Invalid numeric or temporal data must not serialize as a plausible result.
import { buildDrawdownCurve, buildMonthlyReturns } from './backtest-stats.ts';
const trade = (pnl: number, entry_date = '2026-01-01', exit_date = '2026-01-02') => ({ pnl, entry_date, exit_date }) as BacktestTrade;

test('rejects non-finite recorded trade P&L', () => {
  for (const pnl of [NaN, Infinity, -Infinity, '10' as unknown as number]) {
    assert.throws(() => buildSummary([trade(pnl)], metrics));
  }
});
test('rejects a sparse trade list rather than reporting phantom trades', () => {
  assert.throws(() => buildSummary(new Array(2), metrics));
});
test('rejects invalid initial capital and negative fees', () => {
  for (const initialCapital of [0, -100, NaN, Infinity]) assert.throws(() => buildSummary([], { ...metrics, initialCapital }));
  assert.throws(() => buildSummary([], { ...metrics, totalFees: -1 }));
});
test('rejects impossible negative drawdown and fractional streak counters', () => {
  assert.throws(() => buildSummary([], { ...metrics, maxDrawdown: -1 }));
  assert.throws(() => buildSummary([], { ...metrics, maxConsecutiveWins: 1.5 }));
});
test('rejects invalid and reversed holding dates', () => {
  for (const [entry, exit] of [['invalid', '2026-01-02'], ['2026-02-30','2026-03-03'], ['2026-01-03','2026-01-02']]) {
    assert.throws(() => buildSummary([trade(10, entry, exit)], metrics));
  }
});
test('rejects overflow in required P&L aggregates', () => {
  assert.throws(() => buildSummary([trade(1e308), trade(1e308)], metrics));
  assert.throws(() => buildSummary([trade(1e308)], { ...metrics, initialCapital: 1e-300 }));
});
test('sub-millisecond periods and duplicate timestamps cannot create valid samples', () => {
  const summary = buildSummary([], metrics, [{ timestamp: 0, value: 100 }, { timestamp: 0, value: 101 }, { timestamp: 0, value: 102 }], 0.1);
  assert.equal(summary.metric_basis.sample_count, 0);
  assert.equal(summary.metric_basis.period_ms, 0);
  assert.ok(summary.metric_warnings.includes('invalid_or_irregular_equity'));
});
test('negative and fractional timestamps are invalid equity samples', () => {
  for (const start of [-day, 0.5]) {
    const summary = buildSummary([], metrics, curve().map(p => ({ ...p, timestamp: p.timestamp + start })), day);
    assert.equal(summary.metric_basis.sample_count, 0);
    assert.ok(summary.metric_warnings.includes('invalid_or_irregular_equity'));
  }
});
test('sparse equity and non-finite derived returns invalidate all samples', () => {
  const sparse = curve(); delete sparse[3];
  for (const data of [sparse, [{ timestamp: 0, value: 1e-300 }, { timestamp: day, value: 1e300 }, { timestamp: day * 2, value: 1e300 }]]) {
    const summary = buildSummary([], metrics, data, day);
    assert.equal(summary.metric_basis.sample_count, 0);
    assert.ok(summary.metric_warnings.includes('invalid_or_irregular_equity'));
  }
});
test('overflowed variance cannot fabricate a zero Sharpe ratio', () => {
  const summary = buildSummary([], metrics, [{ timestamp: 0, value: 1 }, { timestamp: day, value: 1e200 }, { timestamp: day * 2, value: 1e200 }], day);
  assert.equal(summary.sharpe_ratio, null);
  assert.ok(summary.metric_warnings.includes('sharpe_undefined'));
});
test('an infinite profit factor from finite amounts is flagged as undefined', () => {
  const summary = buildSummary([trade(1e200), trade(-1e-200)], metrics);
  assert.equal(summary.profit_factor, null);
  assert.ok(summary.metric_warnings.includes('profit_factor_non_finite'));
});
test('monthly returns group equivalent instants by UTC rather than textual local month', () => {
  const result = buildMonthlyReturns([trade(10, '2026-01-01', '2026-02-01T00:30:00+01:00'), trade(20, '2026-01-01', '2026-01-31T23:30:00Z')], 100);
  assert.equal(result.length, 1);
  assert.equal(result[0].month, '2026-01');
  assert.equal(result[0].pnl, 30);
});
test('monthly returns reject malformed dates, amounts and overflowing balances', () => {
  assert.throws(() => buildMonthlyReturns([trade(10, '2026-01-01', '2026-02-30')], 100));
  assert.throws(() => buildMonthlyReturns([trade(NaN)], 100));
  assert.throws(() => buildMonthlyReturns([trade(1e308), trade(1e308)], 100));
  assert.throws(() => buildMonthlyReturns([], NaN));
});
test('drawdown rejects malformed, sparse or unordered equity points', () => {
  const sparse = curve(); delete sparse[3];
  for (const data of [sparse, [{ timestamp: 0, value: NaN }], [{ timestamp: day, value: 100 }, { timestamp: 0, value: 90 }]]) {
    assert.throws(() => buildDrawdownCurve(data));
  }
});
test('drawdown preserves insolvency instead of clipping losses at 100 percent', () => {
  const result = buildDrawdownCurve([{ timestamp: 0, value: 100 }, { timestamp: day, value: -10 }]);
  near(result[1].value, 110);
});
