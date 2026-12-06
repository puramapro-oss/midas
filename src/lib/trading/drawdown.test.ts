import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDrawdown, type EquityPoint } from './drawdown.ts';

test('no closed trades -> no drawdown, peak equals base capital', () => {
  const snapshot = computeDrawdown(10_000, []);
  assert.equal(snapshot.peak_capital_usd, 10_000);
  assert.equal(snapshot.current_capital_usd, 10_000);
  assert.equal(snapshot.total_drawdown_pct, 0);
  assert.equal(snapshot.daily_drawdown_pct, 0);
  assert.equal(snapshot.weekly_drawdown_pct, 0);
});

test('a single win moves the peak up and keeps drawdown at zero', () => {
  const now = Date.now();
  const trades: EquityPoint[] = [{ pnl: 500, closed_at: now - 1000 }];
  const snapshot = computeDrawdown(10_000, trades);
  assert.equal(snapshot.peak_capital_usd, 10_500);
  assert.equal(snapshot.current_capital_usd, 10_500);
  assert.equal(snapshot.total_drawdown_pct, 0);
});

test('a loss after a win produces a real drawdown from the peak, not from base capital', () => {
  const now = Date.now();
  const trades: EquityPoint[] = [
    { pnl: 1000, closed_at: now - 3_600_000 }, // peak 11000
    { pnl: -500, closed_at: now - 1_000 }, // equity 10500
  ];
  const snapshot = computeDrawdown(10_000, trades);
  assert.equal(snapshot.peak_capital_usd, 11_000);
  assert.equal(snapshot.current_capital_usd, 10_500);
  // (11000 - 10500) / 11000 = 4.545%
  assert.ok(Math.abs(snapshot.total_drawdown_pct - 4.5454545) < 0.001);
});

test('daily drawdown ignores losses older than 24h', () => {
  const now = Date.now();
  const trades: EquityPoint[] = [
    { pnl: -2000, closed_at: now - 48 * 3_600_000 }, // hors fenetre 24h
    { pnl: 0, closed_at: now - 1_000 },
  ];
  const snapshot = computeDrawdown(10_000, trades);
  assert.equal(snapshot.daily_drawdown_pct, 0);
  // Mais le drawdown total doit bien refleter la perte ancienne.
  assert.ok(snapshot.total_drawdown_pct > 0);
});

test('weekly drawdown captures a loss from 3 days ago', () => {
  const now = Date.now();
  const trades: EquityPoint[] = [
    { pnl: -1000, closed_at: now - 3 * 24 * 3_600_000 },
  ];
  const snapshot = computeDrawdown(10_000, trades);
  assert.ok(snapshot.weekly_drawdown_pct > 0);
  assert.equal(snapshot.daily_drawdown_pct, 0);
});

test('drawdown is never negative when equity recovers above the prior checkpoint', () => {
  const now = Date.now();
  const trades: EquityPoint[] = [
    { pnl: -500, closed_at: now - 2 * 3_600_000 },
    { pnl: 1000, closed_at: now - 1000 },
  ];
  const snapshot = computeDrawdown(10_000, trades);
  assert.equal(snapshot.total_drawdown_pct, 0);
  assert.equal(snapshot.daily_drawdown_pct, 0);
});
