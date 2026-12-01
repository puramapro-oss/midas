import test from 'node:test';
import assert from 'node:assert/strict';
import type { BacktestConfig, Candle } from '@/types/trading';
import type { BaseStrategy, StrategySignal } from './strategies/base-strategy';
import { runBacktest } from './backtest-engine.ts';
import { openTrade, closeTrade, type BacktestResearchRiskContext, type PositionState } from './backtest-position.ts';
import { prepareCapitalExecution, type CapitalBidAskResearchExecution } from './backtest-capital-quotes.ts';

const step = 3600000, start = 1700000000000;
const ohlc = (open = 100, high = open + 0.2, low = open - 0.2, close = open) => ({ open, high, low, close });
function kit(length = 52, spread = 0.2) {
  const config = { symbol: 'BTC/USDT', strategy: 'momentum', timeframe: '1h', initial_capital: 10000,
    fee_rate: 0, slippage_pct: 0, stop_loss_pct: 1, take_profit_pct: 3, trailing_stop: false,
    trailing_stop_pct: 5, leverage: 1, max_concurrent_positions: 1, use_ai_signals: false,
    start_date: new Date(start).toISOString(), end_date: new Date(start + length * step).toISOString(), custom_params: {} } as BacktestConfig;
  const context: BacktestResearchRiskContext = { model: 'base_quote_research', symbol: config.symbol,
    risk_per_trade_pct: 1, holding_period_ms: step, min_notional: 0,
    costs: { fee_rate: 0, commission_per_trade: 1, spread_bps: 0, slippage_bps: 0, liquidity_impact_bps: 0,
      funding_bps_per_period: 0, funding_period_ms: step },
    execution_constraints: { min_quantity: 1, quantity_step: 1, price_tick: 0.00000001 },
    units: { base: 'BTC', quote: 'USDT', capital_currency: 'USDT', commission_currency: 'USDT', quantity: 'base', price: 'quote_per_base' },
    provenance: { kind: 'synthetic', costs: 'explicit fixture fees, no funding/impact model', units: 'synthetic base/quote',
      constraints: 'synthetic integer lots', slippage: 'explicit residual fixture percentage, quote spread separate' } };
  const execution: CapitalBidAskResearchExecution = { mode: 'capital_bid_ask_ohlc_research_v1', symbol: config.symbol,
    interval_ms: step, residual_slippage_pct: 0, fee_rate: 0,
    provenance: { kind: 'synthetic', corpus_sha256: 'a'.repeat(64), source: 'deterministic synthetic quotes, no broker qualification',
      first_timestamp: start, last_timestamp: start + (length - 1) * step, signal_midpoint: 'fieldwise_bid_ask_mean',
      signal_volume: 'captured_last_traded_volume', residual_slippage: 'explicit synthetic residual', fees: 'explicit synthetic fees' },
    quotes: Array.from({ length }, (_, i) => ({ timestamp: start + i * step,
      bid: ohlc(100 - spread / 2), ask: ohlc(100 + spread / 2) })) };
  const candles: Candle[] = execution.quotes.map(q => ({ timestamp: q.timestamp, volume: 7,
    open: (q.bid.open + q.ask.open) / 2, high: (q.bid.high + q.ask.high) / 2,
    low: (q.bid.low + q.ask.low) / 2, close: (q.bid.close + q.ask.close) / 2 }));
  const set = (i: number, mid: ReturnType<typeof ohlc>, width = spread) => {
    const offset = (d: number) => ({ open: mid.open + d, high: mid.high + d, low: mid.low + d, close: mid.close + d });
    const bid = offset(-width / 2), ask = offset(width / 2); execution.quotes[i] = { timestamp: candles[i].timestamp, bid, ask };
    candles[i] = { ...candles[i], open: (bid.open + ask.open) / 2, high: (bid.high + ask.high) / 2,
      low: (bid.low + ask.low) / 2, close: (bid.close + ask.close) / 2 };
  };
  return { config, context, execution, candles, set };
}
const signal = (side: 'buy' | 'sell'): StrategySignal => ({ action: side, confidence: 1, entry_price: 100,
  stop_loss: side === 'buy' ? 99 : 101, take_profit: side === 'buy' ? 103 : 97, reasoning: 'synthetic' });
const strategy = (side: 'buy' | 'sell') => ({ analyze: async () => signal(side) }) as unknown as BaseStrategy;
const state = (): PositionState => ({ capital: 10000, position: null, trades: [], totalFees: 0,
  consecutiveWins: 0, consecutiveLosses: 0, maxConsecutiveWins: 0, maxConsecutiveLosses: 0 });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const run = (k: ReturnType<typeof kit>, side: 'buy' | 'sell') => runBacktest(k.config, k.candles, strategy(side), k.context, k.execution);

for (const side of ['buy', 'sell'] as const) {
  const d = side === 'buy' ? 1 : -1;
  test(`${side}: liquidation quote stop triggers while midpoint does not`, async () => {
    const k = kit(52, 0.4); k.set(51, side === 'buy' ? ohlc(100, 100.2, 99.3) : ohlc(100, 100.7, 99.8));
    const result = await run(k, side), t = result.trades[0]; assert.equal(result.trades.length, 1);
    const entry = 100 + d * 0.2, stop = entry * (1 - d * 0.01);
    assert.ok(side === 'buy' ? k.candles[51].low > stop : k.candles[51].high < stop);
    near(t.entry_price, entry); near(t.exit_price, stop); assert.equal(t.exit_reason, 'stop_loss');
    assert.equal(t.entry_date, new Date(start + 51 * step).toISOString());
  });
  test(`${side}: midpoint target alone cannot trigger a protection`, async () => {
    const k = kit(52, 0.4); k.config.take_profit_pct = 1;
    // Long target101.202 > Bid.high101.1; short target98.802 < Ask.low98.9.
    k.set(51, side === 'buy' ? ohlc(100, 101.3, 99.8) : ohlc(100, 100.2, 98.7));
    const r = await run(k, side); assert.equal(r.trades.length, 1); assert.equal(r.trades[0].exit_reason, 'timeout');
  });
  test(`${side}: target fills when the liquidating side really crosses`, async () => {
    const k = kit(); k.config.take_profit_pct = 1;
    k.set(51, side === 'buy' ? ohlc(100, 102, 99.8) : ohlc(100, 100.2, 98));
    const r = await run(k, side), t = r.trades[0]; assert.equal(r.trades.length, 1);
    assert.equal(t.exit_reason, 'take_profit'); near(t.exit_price, t.entry_price * (1 + d * 0.01));
  });
  test(`${side}: E/S/X, NET and fees count quote spread/residual/commission only once`, async () => {
    const k = kit(); k.config.slippage_pct = k.execution.residual_slippage_pct = 0.1;
    k.config.fee_rate = k.context.costs.fee_rate = k.execution.fee_rate = 0.001;
    k.set(51, ohlc(100, 102, 98)); const r = await run(k, side), t = r.trades[0];
    assert.equal(r.trades.length, 1); const E = (100 + d * 0.1) * (1 + d * 0.001);
    const S = E * (1 - d * 0.01), X = S * (1 - d * 0.001);
    near(t.entry_price, E); near(t.exit_price, X); assert.equal(t.quantity, 76);
    const fees = 1 + 76 * (E + X) * 0.001, lossPerUnit = d * (E - X) + (E + X) * 0.001;
    near(t.fees, fees); near(t.pnl, d * (X - E) * 76 - fees);
    assert.ok(lossPerUnit * 76 + 1 <= 100); assert.ok(lossPerUnit * 77 + 1 > 100);
    const plans = r.config.custom_params.research_planned_stops as Array<{ planned_net_loss: number; risk_budget: number }>;
    near(plans[0].planned_net_loss, -t.pnl); assert.equal(plans[0].risk_budget, 100);
    assert.ok(t.quantity * E + t.quantity * E * 0.001 + 1 <= 10000);
  });
  test(`${side}: wide spread breaches protection at opening, realized gap is not clipped`, async () => {
    const k = kit(52, 4), r = await run(k, side), t = r.trades[0]; assert.equal(r.trades.length, 1);
    assert.equal(t.exit_reason, 'stop_loss'); near(t.entry_price, 100 + d * 2); near(t.exit_price, 100 - d * 2);
    assert.ok(t.pnl < -100); const plans = r.config.custom_params.research_planned_stops as Array<{ planned_net_loss: number }>;
    assert.ok(plans[0].planned_net_loss <= 100); near(t.pnl, -4 * t.quantity - 1);
  });
  test(`${side}: later adverse gap uses liquidating open instead of planned stop`, async () => {
    const k = kit(53); k.set(52, ohlc(side === 'buy' ? 90 : 110));
    const r = await run(k, side), t = r.trades[0]; assert.equal(r.trades.length, 1);
    near(t.exit_price, (side === 'buy' ? 90 : 110) - d * 0.1); assert.ok(t.pnl < -100);
  });
  test(`${side}: prior liquidating extreme trailing applies next bar only`, async () => {
    const k = kit(53); k.config.trailing_stop = true; k.config.stop_loss_pct = 10; k.config.take_profit_pct = 50;
    k.set(51, side === 'buy' ? ohlc(100, 120, 99.8) : ohlc(100, 100.2, 80));
    k.set(52, ohlc(side === 'buy' ? 113 : 87)); const r = await run(k, side), t = r.trades[0];
    assert.equal(r.trades.length, 1); assert.equal(t.exit_reason, 'trailing_stop');
    assert.equal(t.exit_date, new Date(start + 53 * step).toISOString());
    near(t.exit_price, (side === 'buy' ? 113 : 87) - d * 0.1);
  });
  test(`${side}: final close and interim equity use liquidation quotes, not midpoint`, async () => {
    const k = kit(54); k.config.stop_loss_pct = 20; k.config.take_profit_pct = 50;
    k.config.slippage_pct = k.execution.residual_slippage_pct = 0.1;
    k.config.fee_rate = k.execution.fee_rate = k.context.costs.fee_rate = 0.001;
    const mark = side === 'buy' ? 110 : 90;
    k.set(52, ohlc(100, Math.max(mark, 100) + 0.2, Math.min(mark, 100) - 0.2, mark)); k.set(53, ohlc(mark));
    const r = await run(k, side), t = r.trades[0]; assert.equal(r.trades.length, 1); assert.equal(t.exit_reason, 'timeout');
    const qClose = mark - d * 0.1, entryFee = 1 + t.quantity * t.entry_price * 0.001;
    near(r.equity_curve.find(p => p.timestamp === start + 53 * step)!.value,
      10000 - entryFee + d * (qClose - t.entry_price) * t.quantity);
    near(t.exit_price, qClose * (1 - d * 0.001)); near(r.equity_curve.at(-1)!.value, 10000 + t.pnl);
    const report = r.config.custom_params.research_capital_execution as Record<string, unknown>;
    assert.equal(report.equity_basis, 'LIQUIDATING_SIDE_CLOSE_EXCLUDES_FUTURE_EXIT_FEES_AND_SLIPPAGE');
    assert.equal(report.qualification, 'OHLC_RESEARCH_ONLY_NOT_REAL_CFD_COST_OR_EXECUTION_QUALIFIED');
  });
}

test('both intrabar levels touched: stop first, without changing generic convention', async () => {
  const k = kit(); k.config.take_profit_pct = 1; k.set(51, ohlc(100, 105, 95));
  for (const side of ['buy', 'sell'] as const) {
    const r = await run(k, side); assert.equal(r.trades.length, 1); assert.equal(r.trades[0].exit_reason, 'stop_loss');
  }
});
test('NET oracle99 actual open/close; control100 loses101, no gross tolerance', () => {
  const k = kit(52, 0), s = state(), prepared = prepareCapitalExecution(k.config, k.candles, k.execution, true);
  openTrade(s, signal('buy'), k.candles[51], k.config, k.context, prepared);
  assert.equal(s.position?.quantity, 99); closeTrade(s, 99, 'stop_loss', k.candles[51], k.config);
  assert.equal(s.trades.length, 1); assert.equal(s.trades[0].pnl, -100); assert.equal(100 * (100 - 99) + 1, 101);
});
test('direct open enforces cash, lot and minimums after NET sizing', () => {
  const k = kit(); k.config.stop_loss_pct = 0.01;
  k.config.fee_rate = k.context.costs.fee_rate = k.execution.fee_rate = 0.001;
  const prepared = prepareCapitalExecution(k.config, k.candles, k.execution, true), s = state();
  openTrade(s, signal('buy'), k.candles[51], k.config, k.context, prepared);
  assert.equal(s.position?.quantity, 99); assert.ok(s.position!.quantity * s.position!.entryPrice + s.position!.entryFee <= 10000);
  for (const ctx of [{ ...k.context, execution_constraints: { ...k.context.execution_constraints, min_quantity: 100 } },
    { ...k.context, min_notional: 10001 }]) {
    const refused = state(); openTrade(refused, signal('buy'), k.candles[51], k.config, ctx, prepared);
    assert.equal(refused.position, null); assert.equal(refused.capital, 10000); assert.equal(refused.totalFees, 0);
  }
});
test('invalid quote contracts fail before analysis, even for zero-trade strategies', async () => {
  const mutations: Array<(k: ReturnType<typeof kit>) => void> = [
    k => { k.execution.interval_ms = step / 2; }, k => { k.execution.interval_ms = NaN; },
    k => { k.execution.symbol = 'OTHER'; }, k => { k.execution.residual_slippage_pct = 0.2; },
    k => { k.execution.fee_rate = 0.001; }, k => { k.context.costs.fee_rate = 0.001; },
    k => { k.context.costs.spread_bps = 1; }, k => { k.context.costs.slippage_bps = 1; },
    k => { k.execution.provenance.residual_slippage = 'unknown'; }, k => { k.execution.provenance.source = ''; },
    k => { k.execution.provenance.corpus_sha256 = 'not-a-pin'; }, k => { k.execution.provenance.first_timestamp++; },
    k => { k.execution.quotes.pop(); }, k => { k.execution.quotes[51].timestamp++; },
    k => { k.execution.quotes[51].ask.high = NaN; }, k => { k.execution.quotes[51].bid.low = 101; },
    k => { k.execution.quotes[51].ask.open = 99; }, k => { k.candles[51].close += 1e-10; },
    k => { k.candles[51].timestamp += step; k.execution.quotes[51].timestamp += step; },
  ];
  let calls = 0; const hold = { analyze: async () => { calls++; return { action: 'hold', confidence: 1 }; } } as unknown as BaseStrategy;
  for (const mutate of mutations) {
    const k = kit(); mutate(k); await assert.rejects(runBacktest(k.config, k.candles, hold, k.context, k.execution), /Capital|NET research|incomplete/);
  }
  const k = kit(); await assert.rejects(runBacktest(k.config, k.candles, hold, undefined, k.execution), /Capital/);
  assert.equal(calls, 0); const good = await runBacktest(k.config, k.candles, hold, k.context, k.execution);
  assert.equal(good.trades.length, 0); assert.equal(calls, 1);
});
test('direct open refuses unvalidated tokens, missing NET or config mismatch before mutation', () => {
  const k = kit(), prepared = prepareCapitalExecution(k.config, k.candles, k.execution, true)!;
  const s = state(); openTrade(s, signal('buy'), k.candles[51], k.config, undefined, prepared);
  assert.deepEqual(s, state());
  assert.throws(() => openTrade(s, signal('buy'), k.candles[51], k.config, k.context, { ...prepared }), /Unvalidated/);
  assert.throws(() => openTrade(s, signal('buy'), k.candles[51], { ...k.config, slippage_pct: 0.1 }, k.context, prepared), /mismatch/);
  assert.deepEqual(s, state());
});
test('snapshot before async analyze protects quotes/config/context/candles and isolates strategy views', async () => {
  const k = kit(), before = kit(), seen: number[] = [];
  const mutate = { analyze: async (prefix: Candle[]) => {
    seen.push(prefix.length); await Promise.resolve();
    k.candles[51].open = 900; k.execution.quotes[51].ask.open = 900;
    k.execution.residual_slippage_pct = 99; k.config.slippage_pct = 99; k.context.risk_per_trade_pct = 100;
    assert.throws(() => { prefix[0].close = 999; }); prefix.push({ ...prefix[0] }); return signal('buy');
  } } as unknown as BaseStrategy;
  const r = await runBacktest(k.config, k.candles, mutate, k.context, k.execution);
  const baseline = await run(before, 'buy'); assert.deepEqual(r.trades, baseline.trades); assert.deepEqual(seen, [51]);
  assert.equal(before.candles[0].close, 100); assert.equal(r.config.slippage_pct, 0);
});
test('absent opt-in preserves generic three/four-argument paths and explicit risk status', async () => {
  const k = kit(52, 0); k.set(51, ohlc(100, 102, 98));
  const legacy = await runBacktest(k.config, k.candles, strategy('buy'));
  const net = await runBacktest(k.config, k.candles, strategy('buy'), k.context);
  assert.equal(legacy.trades[0].quantity, 100); // Cash bounds legacy gross200 risk to100 units.
  assert.equal(legacy.trades[0].pnl, -100); assert.equal(net.trades[0].quantity, 99); assert.equal(net.trades[0].pnl, -100);
  assert.equal(legacy.config.custom_params.research_risk_status, 'NOT_NET_QUALIFIED');
  assert.equal(net.config.custom_params.research_capital_execution, undefined);
});
