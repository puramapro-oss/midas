import test from 'node:test';
import assert from 'node:assert/strict';
import { MomentumStrategy } from './strategies/momentum.ts';
import { MeanReversionStrategy } from './strategies/mean-reversion.ts';
import { runBacktest } from './backtest-engine.ts';
import type { BacktestConfig } from '@/types/trading';
const config = {pair:'BTC/USDT',timeframe:'1h',risk_per_trade:0.02,allocated_capital:10000};
const data = (n: number, price: (i:number)=>number = ()=>100, range=1) => Array.from({length:n},(_,i)=>{const p=price(i);return {timestamp:1700000000000+i*3600000,open:p,high:p+range,low:p-range,close:p,volume:100};});
const wave=(dir:number,n=60,range=1)=>data(n,i=>100+dir*(.15*i+Math.sin(i*1.5)*2),range);
const extreme=(dir:number,range=1)=>data(60,i=>i===59?100+dir*10:100,range);
const hold=(s:{action:string;stop_loss:number;take_profit:number})=>{assert.equal(s.action,'hold');assert.equal(s.stop_loss,0);assert.equal(s.take_profit,0);};
const protectedSignal=(s:{action:string;entry_price:number;stop_loss:number;take_profit:number;confidence:number}, action:string)=>{assert.equal(s.action,action);assert.ok(s.confidence>=0&&s.confidence<=1);assert.ok(s.stop_loss>0&&s.take_profit>0);assert.ok(action==='buy'?s.stop_loss<s.entry_price&&s.entry_price<s.take_profit:s.take_profit<s.entry_price&&s.entry_price<s.stop_loss);};
for(const override of [{fast_ema:0},{fast_ema:21},{slow_ema:1.5},{rsi_period:NaN},{rsi_oversold:51},{rsi_overbought:49},{rsi_overbought:101},{volume_confirmation:'false'},{atr_sl_multiplier:0},{atr_tp_multiplier:Infinity}]) {
  test(`Momentum rejects invalid override ${JSON.stringify(override)}`,()=>assert.throws(()=>new MomentumStrategy(config,override as never),/Momentum/));
}
for(const override of [{bb_period:1},{bb_std_dev:0},{rsi_period:0},{rsi_oversold:-1},{rsi_overbought:51,rsi_oversold:55},{mean_target_pct:0},{mean_target_pct:1.1},{atr_sl_multiplier:-1},{atr_sl_multiplier:Infinity}]) {
  test(`Mean Reversion rejects invalid override ${JSON.stringify(override)}`,()=>assert.throws(()=>new MeanReversionStrategy(config,override),/Mean Reversion/));
}
test('Momentum cannot fabricate a crossover without a previous slow EMA', async()=>{
  const candles=data(21,i=>100-(.3*i+Math.sin(i*1.5)*2));
  const s=await new MomentumStrategy(config,{volume_confirmation:false}).analyze(candles,{});
  protectedSignal(s,'sell');assert.doesNotMatch(s.reasoning,/crossover/);assert.match(s.reasoning,/continuation/);
});
test('Momentum declines an impossible stop in an extreme-range market',async()=>hold(await new MomentumStrategy(config).analyze(wave(1,60,80),{})));
test('Mean Reversion declines an impossible stop in an extreme-range market',async()=>hold(await new MeanReversionStrategy(config).analyze(extreme(-1,80),{})));
for (const direction of [1,-1]){
  test(`Mean Reversion cannot target away from the mean (${direction})`,async()=>{
    const c=data(60,i=>100+direction*(i<40?0:i<45?-.2:.05-(i-45)*.002),.01);
    hold(await new MeanReversionStrategy(config).analyze(c,{}));
  });
  test(`Momentum retains a valid directional signal (${direction})`,async()=>protectedSignal(await new MomentumStrategy(config).analyze(wave(direction),{}),direction===1?'buy':'sell'));
  test(`Mean Reversion retains a valid extreme signal (${direction})`,async()=>protectedSignal(await new MeanReversionStrategy(config).analyze(extreme(direction),{}),direction===1?'sell':'buy'));
}
test('Momentum and Mean Reversion remain neutral on flat data',async()=>{hold(await new MomentumStrategy(config).analyze(data(60),{}));hold(await new MeanReversionStrategy(config).analyze(data(60),{}));});
for(const [name,Strategy] of [['momentum',MomentumStrategy],['mean_reversion',MeanReversionStrategy]] as const){
  test(`${name} concrete backtest preserves next-open execution and reconciles equity`,async()=>{
    const candles=name==='momentum'?wave(1,90):data(90,i=>i<51?100:i%5===1?90:100);
    const cfg={strategy:name,timeframe:'1h',initial_capital:10000,fee_rate:.001,slippage_pct:0,trailing_stop:false,stop_loss_pct:2,take_profit_pct:6} as BacktestConfig;
    const r=await runBacktest(cfg,candles,new Strategy(config));assert.ok(r.trades.length>0);
    for (const t of r.trades){const c=candles.find(c=>c.timestamp===Date.parse(t.entry_date));assert.ok(c);assert.equal(t.entry_price,c.open);}
    assert.ok(Math.abs(r.equity_curve.at(-1)!.value-(10000+r.summary.total_pnl))<1e-8);
    assert.ok(Math.abs(r.summary.total_fees-r.trades.reduce((s,t)=>s+t.fees,0))<1e-8);
  });
}

import { ScalpingStrategy } from './strategies/scalping.ts';
import { SwingStrategy } from './strategies/swing.ts';
const bodyWave=(direction:number,n=60,slope=.05)=>data(n,i=>100+direction*(slope*i+Math.sin(i*1.5)*.4),.04).map(c=>({...c,open:c.close-direction*.2,high:Math.max(c.close,c.close-direction*.2)+.04,low:Math.min(c.close,c.close-direction*.2)-.04}));
for(const override of [{ema_fast:0},{ema_fast:13},{ema_medium:1.5},{rsi_period:NaN},{rsi_lower:51},{rsi_upper:49},{rsi_upper:101},{atr_sl_multiplier:0},{atr_tp_multiplier:Infinity},{min_volume_ratio:0},{max_spread_pct:NaN},{max_spread_pct:-1}]) {
  test(`Scalping rejects invalid override ${JSON.stringify(override)}`,()=>assert.throws(()=>new ScalpingStrategy(config,override),/Scalping/));
}
for(const override of [{ema_fast:0},{ema_fast:26},{ema_trend:26},{ema_slow:1.5},{rsi_period:0},{rsi_oversold:-1},{rsi_overbought:49},{atr_sl_multiplier:0},{atr_tp_multiplier:Infinity},{swing_lookback:0},{swing_lookback:1.5}]) {
  test(`Swing rejects invalid override ${JSON.stringify(override)}`,()=>assert.throws(()=>new SwingStrategy(config,override),/Swing/));
}
test('Scalping cannot fabricate a bearish crossover without a previous medium EMA',async()=>hold(await new ScalpingStrategy(config).analyze(bodyWave(-1,13,.03),{})));
test('Scalping never treats zero liquidity as a volume confirmation',async()=>{
  const candles=bodyWave(1).map(c=>({...c,volume:0}));hold(await new ScalpingStrategy(config).analyze(candles,{}));
});
test('Scalping cannot return an impossible target even with a valid positive configured multiplier',async()=>hold(await new ScalpingStrategy(config,{atr_tp_multiplier:100000}).analyze(bodyWave(-1),{})));
test('Swing refuses to use a partial configured swing history',async()=>assert.rejects(new SwingStrategy(config,{swing_lookback:500}).analyze(bodyWave(1,205),{}),/swing history/i));
test('Swing cannot return an impossible stop even with a valid positive configured multiplier',async()=>hold(await new SwingStrategy(config,{atr_sl_multiplier:100000}).analyze(bodyWave(1,205),{})));
for(const direction of [1,-1]){
  test(`Scalping retains valid directional signal (${direction})`,async()=>protectedSignal(await new ScalpingStrategy(config).analyze(bodyWave(direction),{}),direction===1?'buy':'sell'));
  test(`Swing retains valid directional signal (${direction})`,async()=>protectedSignal(await new SwingStrategy(config).analyze(bodyWave(direction,205),{}),direction===1?'buy':'sell'));
}
test('Scalping and Swing remain neutral on flat data',async()=>{hold(await new ScalpingStrategy(config).analyze(data(205),{}));hold(await new SwingStrategy(config).analyze(data(205),{}));});
for(const [name,Strategy] of [['scalping',ScalpingStrategy],['swing',SwingStrategy]] as const){
  test(`${name} concrete backtest preserves next-open execution and reconciles equity`,async()=>{
    const candles=bodyWave(1,name==='swing'?230:90);
    const cfg={strategy:name,timeframe:'1h',initial_capital:10000,fee_rate:.001,slippage_pct:0,trailing_stop:false,stop_loss_pct:2,take_profit_pct:6} as BacktestConfig;
    const r=await runBacktest(cfg,candles,new Strategy(config));assert.ok(r.trades.length>0);
    for (const t of r.trades){const c=candles.find(c=>c.timestamp===Date.parse(t.entry_date));assert.ok(c);assert.equal(t.entry_price,c.open);}
    assert.ok(Math.abs(r.equity_curve.at(-1)!.value-(10000+r.summary.total_pnl))<1e-8);
    assert.ok(Math.abs(r.summary.total_fees-r.trades.reduce((s,t)=>s+t.fees,0))<1e-8);
  });
}

import { SmartEntryStrategy } from './strategies/smart-entry.ts';
for(const override of [{ema_fast:0},{ema_fast:21},{ema_trend:21},{ema_slow:1.5},{rsi_period:0},{bb_period:1},{min_confluence_score:0},{min_confluence_score:101},{min_confluence_score:NaN},{atr_sl_multiplier:0},{atr_tp_multiplier:Infinity}]) {
  test(`Smart Entry rejects invalid override ${JSON.stringify(override)}`,()=>assert.throws(()=>new SmartEntryStrategy(config,override),/Smart Entry/));
}
const smart=()=>new SmartEntryStrategy(config);
const flat=data(205,()=>128,0);
test('Smart Entry does not classify equal highs/lows as a downtrend',()=>{
  assert.equal(smart()['checkTrendConsistency'](flat).signal,'neutral');
});
test('Smart Entry does not classify identical support and resistance as bullish',()=>{
  assert.equal(smart()['checkKeyLevels'](flat,128).signal,'neutral');
});
test('Smart Entry does not classify overlapping Fibonacci levels as directional',()=>{
  assert.equal(smart()['checkKeyLevels'](data(205,()=>100,1),100).signal,'neutral');
});
test('Smart Entry does not classify a high-volume doji as bearish',()=>{
  const c=structuredClone(flat); c.at(-1)!.volume=10000;
  assert.equal(smart()['checkVolumeProfile'](c).signal,'neutral');
});
test('Smart Entry reports missing volume rather than inventing a normal ratio',()=>{
  const c=flat.map(c=>({...c,volume:0}));const factor=smart()['checkVolumeProfile'](c);
  assert.equal(factor.signal,'neutral');assert.match(factor.detail,/unavailable|zero/i);
});
test('Smart Entry flat history yields seven neutral factors and no executable signal',async()=>{
  const s=await smart().analyze(flat,{});hold(s);assert.match(s.reasoning,/Bullish: 0, Bearish: 0, Neutral: 7/);
});
const smartFixture=(dir:number,n=205)=>data(n,i=>100+dir*(.03*i+Math.sin(i*1.5)*.4-(i===204?1:0)),.04).map((c,i)=>({...c,open:c.close-dir*.2,high:Math.max(c.close,c.close-dir*.2)+.04,low:Math.min(c.close,c.close-dir*.2)-.04,volume:i===204?1000:100}));
for(const direction of [1,-1]){
  test(`Smart Entry retains directional confluence on synthetic history (${direction})`,async()=>protectedSignal(await new SmartEntryStrategy(config,{min_confluence_score:25}).analyze(smartFixture(direction),{}),direction===1?'buy':'sell'));
}
test('Smart Entry cannot return an impossible stop at extreme ATR multiplier',async()=>hold(await new SmartEntryStrategy(config,{min_confluence_score:25,atr_sl_multiplier:100000}).analyze(smartFixture(1),{})));
test('Smart Entry default threshold remains conservative on the synthetic fixture',async()=>hold(await smart().analyze(smartFixture(1),{})));
test('Smart Entry concrete backtest fills the next opening and reconciles capital and fees',async()=>{
  const candles=smartFixture(1,210);const cfg={strategy:'smart_entry',timeframe:'1h',initial_capital:10000,fee_rate:.001,slippage_pct:0,trailing_stop:false,stop_loss_pct:2,take_profit_pct:6} as BacktestConfig;
  const r=await runBacktest(cfg,candles,new SmartEntryStrategy(config,{min_confluence_score:25}));assert.ok(r.trades.length>0);
  for(const t of r.trades){const c=candles.find(c=>c.timestamp===Date.parse(t.entry_date));assert.ok(c);assert.equal(t.entry_price,c.open);}
  assert.ok(Math.abs(r.equity_curve.at(-1)!.value-(10000+r.summary.total_pnl))<1e-8);
  assert.ok(Math.abs(r.summary.total_fees-r.trades.reduce((s,t)=>s+t.fees,0))<1e-8);
});
