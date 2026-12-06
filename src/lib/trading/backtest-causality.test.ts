import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from './backtest-engine.ts';
import type { BacktestResearchRiskContext } from './backtest-position.ts';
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

function netContext(): BacktestResearchRiskContext {
  return { model: 'base_quote_research', symbol: config.symbol, risk_per_trade_pct: 1,
    holding_period_ms: 3600000, min_notional: 0,
    costs: { fee_rate: 0, commission_per_trade: 1, spread_bps: 0, slippage_bps: 0,
      liquidity_impact_bps: 0, funding_bps_per_period: 0, funding_period_ms: 3600000 },
    execution_constraints: { min_quantity: 1, quantity_step: 1, price_tick: 0.01 },
    units: { base: 'BTC', quote: 'USDT', capital_currency: 'USDT', commission_currency: 'USDT', quantity: 'base', price: 'quote_per_base' },
    provenance: { kind: 'synthetic', costs: 'explicit fixture costs', units: 'synthetic base/quote',
      constraints: 'integer fixture lot', slippage: 'explicit zero config slippage' } };
}
function netCandles(length = 52) {
  return Array.from({ length }, (_, i) => ({ timestamp: 1700000000000 + i * 3600000,
    open: 100, high: 100.5, low: 99.5, close: 100, volume: 100 }));
}
function sideStrategy(side: 'buy' | 'sell'): BaseStrategy {
  return { analyze: async () => ({ action: side, confidence: 1, entry_price: 100,
    stop_loss: side === 'buy' ? 99 : 101, take_profit: side === 'buy' ? 104 : 96, reasoning: 'synthetic integration' }) } as unknown as BaseStrategy;
}
for (const side of ['buy', 'sell'] as const) {
  test(`NET engine ${side}: next-open 99-unit actual stop before target, no gross fallback`, async () => {
    const cfg = { ...config, stop_loss_pct: 1, take_profit_pct: 1, fee_rate: 0 };
    const candles = netCandles(); candles[51] = { ...candles[51], high: 102, low: 98 };
    const result = await runBacktest(cfg, candles, sideStrategy(side), netContext());
    assert.equal(result.trades.length, 1); const trade = result.trades[0];
    assert.equal(trade.side, side); assert.equal(trade.quantity, 99); assert.equal(trade.exit_reason, 'stop_loss');
    assert.equal(trade.entry_date, new Date(candles[51].timestamp).toISOString());
    assert.equal(trade.exit_date, new Date(candles[51].timestamp + 3600000).toISOString());
    assert.equal(trade.pnl, -100); assert.equal(trade.fees, 1);
    assert.equal(result.summary.total_pnl, -100); assert.equal(result.summary.total_fees, 1);
    assert.equal(result.equity_curve.at(-1)!.value, 9900); assert.equal(result.summary.max_drawdown, 100);
    assert.equal(result.config.custom_params.research_risk_status, 'MODELED_NET_STOP_ONLY');
    assert.deepEqual(result.config.custom_params.research_risk_context, netContext());
  });
  test(`NET engine ${side}: adverse gap is actual loss, never clipped to planned stop budget`, async () => {
    const cfg = { ...config, stop_loss_pct: 1, fee_rate: 0 };
    const candles = netCandles(53); const gap = side === 'buy' ? 95 : 105;
    candles[52] = { ...candles[52], open: gap, close: gap, high: gap + 0.5, low: gap - 0.5 };
    const result = await runBacktest(cfg, candles, sideStrategy(side), netContext());
    assert.equal(result.trades.length, 1); const trade = result.trades[0];
    assert.equal(trade.quantity, 99); assert.equal(trade.entry_price, 100); assert.equal(trade.exit_price, gap);
    assert.equal(trade.pnl, -496); assert.equal(trade.fees, 1);
    assert.deepEqual(result.config.custom_params.research_planned_stops, [{ entry_date: trade.entry_date,
      side, quantity: 99, planned_net_loss: 100, risk_budget: 100 }]);
    assert.equal(result.equity_curve.at(-1)!.value, 9504); assert.equal(result.summary.max_drawdown, 496);
    assert.equal(result.config.custom_params.research_gap_risk, 'REALIZED_GAP_LOSS_MAY_EXCEED_PLANNED_STOP_BUDGET');
  });
}

test('engine validates NET context before analysis even when no strategy trade would occur', async () => {
  const cfg = { ...config, fee_rate: 0 }; const ctx = netContext(); let calls = 0;
  const hold = { analyze: async () => { calls++; return { action: 'hold', confidence: 1 }; } } as unknown as BaseStrategy;
  const invalid = [null, { ...ctx, risk_per_trade_pct: 1.01 }, { ...ctx, symbol: 'OTHER' },
    { ...ctx, costs: { ...ctx.costs, spread_bps: 1 } }, { ...ctx, costs: { ...ctx.costs, slippage_bps: 1 } },
    { ...ctx, costs: { ...ctx.costs, liquidity_impact_bps: 1 } }, { ...ctx, costs: { ...ctx.costs, funding_bps_per_period: 1 } },
    { ...ctx, costs: { ...ctx.costs, commission_per_trade: undefined } }, { ...ctx, costs: { ...ctx.costs, fee_rate: 0.001 } },
    { ...ctx, units: { ...ctx.units, commission_currency: 'EUR' } }, { ...ctx, provenance: { ...ctx.provenance, constraints: '' } }];
  for (const value of invalid) {
    await assert.rejects(runBacktest(cfg, netCandles(), hold, value as BacktestResearchRiskContext), /NET research risk context/);
  }
  assert.equal(calls, 0);
  const valid = await runBacktest(cfg, netCandles(), hold, ctx);
  assert.equal(valid.trades.length, 0); assert.equal(calls, 1); // Coverage only, never performance qualification.
  const legacy = await runBacktest(cfg, netCandles(), hold);
  assert.equal(legacy.config.custom_params.research_risk_status, 'NOT_NET_QUALIFIED');
});

test('engine snapshots the NET context before awaiting strategy code', async () => {
  const cfg = { ...config, fee_rate: 0, stop_loss_pct: 1 }; const ctx = netContext();
  const candles = netCandles(); candles[51] = { ...candles[51], low: 98 };
  const mutating = { analyze: async () => { ctx.risk_per_trade_pct = 100; ctx.costs.commission_per_trade = 0;
    return { action: 'buy', confidence: 1, entry_price: 100, stop_loss: 99, take_profit: 104, reasoning: 'mutation fixture' };
  } } as unknown as BaseStrategy;
  const result = await runBacktest(cfg, candles, mutating, ctx);
  assert.equal(result.trades.length, 1); assert.equal(result.trades[0].quantity, 99); assert.equal(result.trades[0].pnl, -100);
  assert.equal((result.config.custom_params.research_risk_context as BacktestResearchRiskContext).risk_per_trade_pct, 1);
});
