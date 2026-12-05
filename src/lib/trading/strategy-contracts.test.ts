import test from 'node:test';
import assert from 'node:assert/strict';
import { GridStrategy } from './strategies/grid.ts';
import { DCAStrategy } from './strategies/dca.ts';
const config = { pair: 'BTC/USDT', timeframe: '1h', risk_per_trade: 0.02, allocated_capital: 10000 };
const data = (n = 60, price = 100, range = 1) => Array.from({length:n}, (_, i) => ({timestamp: 1700000000000 + i * 3600000, open:price, high:price + range, low:price - range, close:price, volume:100}));
const changed = (price: number, range = 1) => ({...data(60,price,range).at(-1)!});
const dca = () => new DCAStrategy(config);
const grid = () => new GridStrategy(config);
const hold = (s: {action:string;stop_loss:number;take_profit:number}) => {assert.equal(s.action,'hold');assert.equal(s.stop_loss,0);assert.equal(s.take_profit,0);};

test('DCA retains normal scheduled signal and ordered protection', async () => {
  const s = await dca().analyze(data(), {});
  assert.equal(s.action,'buy'); assert.ok(s.stop_loss < s.entry_price && s.take_profit > s.entry_price);
});
test('DCA pauses during a confirmed crash', async () => {
  const c=data(); c[59]=changed(80); hold(await dca().analyze(c, {}));
});
test('DCA respects the 24 candle cooldown boundary', async () => {
  hold(await dca().analyze(data(), {last_dca_candle_index:36}));
  assert.equal((await dca().analyze(data(), {last_dca_candle_index:35})).action,'buy');
});
test('DCA cannot trade without the full crash history', async () => hold(await dca().analyze(data(23),{})));
for (const index of [-1, '0', null, 0.5, 60, NaN, Infinity]) {
  test(`DCA rejects malformed previous execution index ${String(index)}`, async () => {
    await assert.rejects(dca().analyze(data(), {last_dca_candle_index:index}), /DCA/);
  });
}
test('DCA rejects invalid crash-history candle outside the RSI window', async () => {
  const c=data(); c[36]={...c[36], close:0}; await assert.rejects(dca().analyze(c,{}), /candle/i);
});
test('DCA rejects missing candle in crash-history window', async () => {
  const c=data(); delete c[37]; await assert.rejects(dca().analyze(c,{}), /candle/i);
});
test('DCA cannot signal a zero-distance stop and target', async () => hold(await dca().analyze(data(60,100,0),{})));
test('DCA cannot signal a negative stop', async () => hold(await dca().analyze(data(60,1,0.9),{})));
test('DCA distinguishes its illustrative amount from execution sizing', async () => {
  assert.match((await dca().analyze(data(),{})).reasoning, /indicatif.*exécution/i);
});
for (const override of [{interval_candles:0},{interval_candles:1.5},{crash_threshold_pct:NaN},{crash_threshold_pct:0},{base_amount:Infinity},{rsi_oversold:80},{base_amount:-1}]) {
  test(`DCA rejects invalid override ${JSON.stringify(override)}`, () => assert.throws(()=>new DCAStrategy(config,override),/DCA/));
}
test('Grid holds when lower and upper bands offer no directional evidence', async () => hold(await grid().analyze(data(),{})));
test('Grid holds on a completely flat market', async () => hold(await grid().analyze(data(60,100,0),{})));
test('Grid retains directional lower and upper band signals on nondegenerate data', async () => {
  const low=data(); low[59]=changed(90); const high=data();high[59]=changed(110);
  const l=await grid().analyze(low,{}), h=await grid().analyze(high,{});
  assert.equal(l.action,'buy'); assert.ok(l.stop_loss < l.entry_price && l.take_profit > l.entry_price);
  assert.equal(h.action,'sell'); assert.ok(h.stop_loss > h.entry_price && h.take_profit < h.entry_price);
});
for (const override of [{range_pct:0},{range_pct:200},{range_pct:NaN},{grid_levels:0},{grid_levels:1.5},{bias:'unknown'}]) {
  test(`Grid rejects invalid override ${JSON.stringify(override)}`, () => assert.throws(()=>new GridStrategy(config,override as never),/Grid/));
}
test('Grid cannot return negative stop despite extreme volatility', async () => {
  const c=data(60,10,9);c[59]=changed(1,0.9);hold(await grid().analyze(c,{}));
});

test('real DCA backtest respects cooldown across realized trades and reconciles net equity', async () => {
  const {runBacktest} = await import('./backtest-engine.ts');
  const candles = data(130,100,4);
  const result = await runBacktest({strategy:'dca',timeframe:'1h',initial_capital:10000,fee_rate:0.001,
    slippage_pct:0,trailing_stop:false,stop_loss_pct:2,take_profit_pct:6} as import('@/types/trading').BacktestConfig,candles,dca());
  assert.ok(result.trades.length >= 2);
  for (let i=1;i<result.trades.length;i++) assert.ok(Date.parse(result.trades[i].entry_date)-Date.parse(result.trades[i-1].entry_date)>=24*3600000);
  assert.ok(Math.abs(result.equity_curve.at(-1)!.value-(10000+result.summary.total_pnl))<1e-8);
});
test('real Grid backtest avoids trades on neutral flat-close history', async () => {
  const {runBacktest} = await import('./backtest-engine.ts');
  const result = await runBacktest({strategy:'grid',timeframe:'1h',initial_capital:10000,fee_rate:0.001,
    slippage_pct:0,trailing_stop:false,stop_loss_pct:2,take_profit_pct:6} as import('@/types/trading').BacktestConfig,data(65),grid());
  assert.equal(result.trades.length,0); assert.equal(result.summary.total_fees,0);
  assert.equal(result.equity_curve.at(-1)!.value,10000);
});
test('real Grid backtest fills a directional signal only at the subsequent open', async () => {
  const {runBacktest} = await import('./backtest-engine.ts');
  const candles=data(52);candles[50]={...candles[50],open:90,high:91,low:89,close:90};
  candles[51]={...candles[51],open:95,high:96,low:94,close:95};
  const result=await runBacktest({strategy:'grid',timeframe:'1h',initial_capital:10000,fee_rate:0.001,
    slippage_pct:0,trailing_stop:false,stop_loss_pct:2,take_profit_pct:6} as import('@/types/trading').BacktestConfig,candles,grid());
  assert.equal(result.trades.length,1);assert.equal(result.trades[0].entry_price,95);
  assert.equal(result.trades[0].entry_date,new Date(candles[51].timestamp).toISOString());
});
