import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from './backtest-engine.ts';
import { buildMonthlyReturns } from './backtest-stats.ts';
import type { BaseStrategy } from './strategies/base-strategy';
import type { BacktestConfig, BacktestTrade } from '@/types/trading';

const config = { symbol: 'BTC/USDT', strategy: 'momentum', stop_loss_pct: 5, take_profit_pct: 20, timeframe: '1h', initial_capital: 10000, fee_rate: 0.001, slippage_pct: 0, trailing_stop: false } as BacktestConfig;
const strategy = { analyze: async () => ({ action: 'buy', confidence: 0.8, entry_price: 100, stop_loss: 95, take_profit: 120, reasoning: 'test' }) } as unknown as BaseStrategy;

test('a completed-candle signal fills at the next open and final equity includes both fees', async () => {
  const candles = Array.from({ length: 52 }, (_, i) => ({ timestamp: 1700000000000 + i * 3600000,
    open: i === 51 ? 105 : 100, high: i === 51 ? 107 : 101, low: i === 51 ? 104 : 99,
    close: i === 51 ? 106 : 100, volume: 100 }));
  const result = await runBacktest(config, candles, strategy);
  assert.equal(result.trades.length, 1);
  assert.equal(result.trades[0].entry_price, 105);
  assert.equal(result.trades[0].entry_date, new Date(candles[51].timestamp).toISOString());
  assert.ok(Math.abs(result.equity_curve.at(-1)!.value - (10000 + result.summary.total_pnl)) < 1e-8);
  assert.ok(Math.abs(result.summary.total_fees - result.trades[0].fees) < 1e-8);
});
test('a signal on the last available candle cannot be filled retrospectively', async () => {
  const candles = Array.from({ length: 51 }, (_, i) => ({ timestamp: 1700000000000 + i * 3600000,
    open: 100, high: 101, low: 99, close: 100, volume: 100 }));
  await assert.rejects(runBacktest(config, candles, strategy), /Insufficient/);
});
test('monthly realized returns use opening capital including prior net results', () => {
  const trades = [{ exit_date: '2026-01-30', pnl: 100 }, { exit_date: '2026-02-20', pnl: -110 }] as BacktestTrade[];
  const returns = buildMonthlyReturns(trades, 1000);
  assert.equal(returns[0].pnl_pct, 10);
  assert.equal(returns[1].pnl_pct, -10);
});

test('invalid candles and a strategy exception cannot masquerade as a completed backtest', async () => {
  const candles = Array.from({ length: 52 }, (_, i) => ({ timestamp: 1700000000000 + i * 3600000,
    open: 100, high: 101, low: 99, close: 100, volume: 100 }));
  await assert.rejects(runBacktest(config, candles.filter((_, i) => i !== 20), strategy), /incomplete/);
  await assert.rejects(runBacktest(config, candles, { analyze: async () => { throw new Error('broken'); } } as unknown as BaseStrategy), /incomplete backtest discarded/);
  await assert.rejects(runBacktest({ ...config, leverage: 10 }, candles, strategy), /unsupported/);
});

test('final liquidation cannot leave an invisible equity peak in drawdown', async () => {
  const candles = Array.from({ length: 52 }, (_, i) => ({ timestamp: 1700000000000 + i * 3600000,
    open: 100, high: i === 51 ? 111 : 101, low: 99, close: i === 51 ? 110 : 100, volume: 100 }));
  const result = await runBacktest(config, candles, strategy);
  // Independent: risk 200 / stop distance 5 = 40 units, gross 400, fees 4+4.4.
  assert.equal(result.trades[0].quantity, 40);
  assert.ok(Math.abs(result.summary.total_pnl - 391.6) < 1e-9);
  assert.ok(Math.abs(result.summary.total_fees - 8.4) < 1e-9);
  assert.ok(Math.abs(result.equity_curve.at(-1)!.value - 10391.6) < 1e-9);
  assert.equal(result.summary.max_drawdown, 0); assert.equal(Math.max(...result.drawdown_curve.map(p => p.value)), 0);
});

test('strategy only sees completed prefixes; mutable aliases and invalid signals are rejected', async () => {
  const candles = Array.from({ length: 54 }, (_, i) => ({ timestamp: 1700000000000 + i * 3600000, open: 100, high: 101, low: 99, close: 100, volume: 100 }));
  const seen: number[] = [];
  await runBacktest(config, candles, { analyze: async (prefix: typeof candles) => {
    seen.push(prefix.length); assert.equal(prefix.at(-1)!.timestamp, candles[prefix.length - 1].timestamp);
    return { action: 'hold', confidence: 1 };
  } } as unknown as BaseStrategy);
  assert.deepEqual(seen, [51, 52, 53]);
  await assert.rejects(runBacktest(config, candles, { analyze: async (prefix: typeof candles) => { prefix[0].close = 999; return { action: 'hold', confidence: 1 }; } } as unknown as BaseStrategy), /incomplete backtest discarded/);
  assert.equal(candles[0].close, 100);
  for (const signal of [{ action: 'buy', confidence: NaN }, { action: 'unknown', confidence: 1 }, { action: 'buy', confidence: 1, entry_price: 100, stop_loss: NaN, take_profit: 120 }]) {
    await assert.rejects(runBacktest(config, candles, { analyze: async () => signal } as unknown as BaseStrategy), /incomplete backtest discarded/);
  }
});

test('same-bar stop and target assume stop first; a new trailing extreme applies next bar', async () => {
  const { checkPositionClose } = await import('./backtest-position.ts');
  const position = { side: 'buy' as const, entryPrice: 100, quantity: 1, entryFee: 0, stopLoss: 95, takeProfit: 120, trailingStopHighest: 100, trailingStopLowest: 100, entryDate: '2024-01-01T00:00:00Z', confidence: 1 };
  const candle = { timestamp: 0, open: 100, high: 125, low: 90, close: 110, volume: 1 };
  assert.deepEqual(checkPositionClose({ ...position }, candle, config), { exitPrice: 95, reason: 'stop_loss' });
  const trailing = { ...config, trailing_stop: true, trailing_stop_pct: 5 };
  const pos = { ...position, takeProfit: 200 };
  assert.equal(checkPositionClose(pos, { ...candle, high: 120, low: 99 }, trailing), null);
  assert.deepEqual(checkPositionClose(pos, { ...candle, open: 113, high: 115, low: 112 }, trailing), { exitPrice: 113, reason: 'trailing_stop' });
});

test('monthly grouping uses UTC closing instant and becomes undefined after exhausted capital', () => {
  const trades = [{ exit_date: '2026-02-01T00:30:00+01:00', pnl: -100 }, { exit_date: '2026-02-02T00:00:00Z', pnl: 10 }] as BacktestTrade[];
  const returns = buildMonthlyReturns(trades, 100);
  assert.equal(returns[0].month, '2026-01'); assert.equal(returns[0].pnl_pct, -100); assert.equal(returns[1].pnl_pct, null);
});
