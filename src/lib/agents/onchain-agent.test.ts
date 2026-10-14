// Explicit offline adapter fixtures. No network, Redis, model or execution call.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { buildSignals, observationTime, sevenDayChange } from './onchain-agent-signals';
import type { BinanceAdvancedData } from '@/lib/exchange/binance-advanced';
let serial = 0;
const now = Date.now() - 60000;
const empty = () => ({openInterest:null,fundingRate:null,topLongShortRatio:null,takerRatio:null,globalRatio:null,orderBookWalls:{bids:[],asks:[]},whaleTransactions:[],ticker24h:null});
const funding = (value = .0015) => ({...empty(),fundingRate:{symbol:'BTCUSDT',fundingRate:value,fundingTime:now,markPrice:50000}});
const whale = (time=now) => ({price:50000,qty:10,quoteQty:500000,time,isBuyerMaker:false});
const history = () => Array.from({length:8},(_,i)=>({date:Math.floor(now/1000)-(7-i)*86400,totalLiquidityUSD:100+i*10}));
async function run(t:TestContext, fixtures:Record<string,unknown>={}) {
  const get = async (key:string) => { if(fixtures[key] === 'ERROR') throw new Error('private upstream detail'); return fixtures[key] ?? null; };
  t.mock.module('@/lib/exchange/binance-advanced',{namedExports:{getAdvancedData:()=>get('futures'),analyzeFuturesSentiment:()=>({signal:'NEUTRAL',confidence:0,reasons:[]})}});
  t.mock.module('@/lib/data/binance',{namedExports:{fetchWhaleTrades:()=>get('whales')}});
  t.mock.module('@/lib/data/defillama',{namedExports:{getTVL:()=>get('tvl'),analyzeTVLTrend:()=>({trend:'bullish',change7d:999})}});
  t.mock.module('@/lib/data/etherscan',{namedExports:{fetchEthPrice:()=>get('eth'),fetchGasOracle:()=>get('gas')}});
  t.mock.method(globalThis,'fetch',async()=>{throw new Error('UNMOCKED_NETWORK_FORBIDDEN');});
  try { const {analyzeOnChain}=await import(`./onchain-agent.ts?fixture=${++serial}`); return await analyzeOnChain('BTC/USDT'); }
  finally {t.mock.reset();}
}
test('onchain: total failure and empty adapter payloads are unavailable, never positive-confidence neutral',async t=>{
  for(const f of [{futures:'ERROR',whales:'ERROR',tvl:'ERROR',eth:'ERROR',gas:'ERROR'},{futures:empty(),whales:[]}]) {
    const r=await run(t,f); assert.equal(r.confidence,0);assert.equal(r.data.available,false);
    assert.equal(r.data.availability,'unavailable'); assert.equal(r.data.whales.count,null);
    assert.equal(r.data.defi.tvl_change_7d_pct,null); assert.equal(r.data.ethereum.activity_level,null);
    assert.doesNotMatch(r.reasoning,/private upstream/);
  }
});
for(const [rate,signal] of [[.0015,'bearish'],[-.001,'bullish'],[0,'neutral']] as const) {
 test(`onchain: dated funding nominal ${signal} and partial provenance`,async t=>{
  const r=await run(t,{futures:funding(rate)});assert.equal(r.signal,signal); assert.equal(r.data.available,true);
  assert.equal(r.data.availability,'partial'); assert.ok(r.confidence>0); assert.equal(r.data.confidence_kind,'heuristic_uncalibrated');
  assert.equal(r.data.sources[0].observed_at,new Date(now).toISOString()); assert.equal(r.data.sources[0].freshness,'unknown');
 });
}
test('onchain: malformed funding, cross-symbol and contradictory ratios do not vote',async t=>{
 const cases=[{...funding(),fundingRate:{...funding().fundingRate,fundingRate:Infinity}},
  {...funding(),fundingRate:{...funding().fundingRate,fundingTime:Date.now()+86400000}},
  {...funding(),fundingRate:{...funding().fundingRate,fundingTime:undefined}},
  {...funding(),fundingRate:{...funding().fundingRate,symbol:'ETHUSDT'}},
  {...empty(),topLongShortRatio:{symbol:'BTCUSDT',longAccount:.8,shortAccount:.8,longShortRatio:4,timestamp:now}},
  {...empty(),topLongShortRatio:{symbol:'BTCUSDT',longAccount:Infinity,shortAccount:0,longShortRatio:4,timestamp:now}}];
 for(const futures of cases) {const r=await run(t,{futures});assert.equal(r.data.available,false);assert.equal(r.confidence,0);}
});
test('onchain: validated whales have dated net flow; invalid rows/chronology are unknown',async t=>{
 const valid=await run(t,{whales:[whale()]}); assert.equal(valid.signal,'bullish');assert.equal(valid.data.whales.net_flow_usd,500000);
 for(const whales of [[{...whale(),quoteQty:Infinity}],[{...whale(),qty:NaN}],[{...whale(),time:undefined}],
  [whale(Date.now()+86400000)],[whale(now),whale(now-1)],[{...whale(),isBuyerMaker:'false'}],
  [{...whale(),quoteQty:100}],[{...whale(),qty:1,quoteQty:50000}]]) {
  const r=await run(t,{whales});assert.equal(r.confidence,0);assert.equal(r.data.whales.net_flow_usd,null);
 }
});
test('onchain: real seven-day TVL interval; invalid history cannot use adapter fabricated fallback',async t=>{
 const r=await run(t,{tvl:{name:'fixture',history:history()}});
 assert.equal(r.data.defi.tvl_change_7d_pct,70);assert.equal(r.signal,'bullish');
 for(const h of [history().slice(1),history().map(p=>({...p,date:now/1000})),history().reverse(),history().map(p=>({date:p.date}))]) {
  const r=await run(t,{tvl:{name:'fixture',history:h}});assert.equal(r.confidence,0);assert.equal(r.data.defi.tvl_change_7d_pct,null);
 }
});
test('onchain: price requires timestamp; undated gas and ticker do not create votes',async t=>{
 for(const eth of [{ethusd:'Infinity',ethusd_timestamp:String(now/1000)},{ethusd:'2000'},{ethusd:'2000',ethusd_timestamp:'2099-01-01'}]) {
  const r=await run(t,{eth,gas:{ProposeGasPrice:'99'},futures:{...empty(),ticker24h:{priceChangePercent:10}}});
  assert.equal(r.data.available,false); assert.equal(r.data.ethereum.eth_price_usd,null);
  assert.equal(r.data.ethereum.activity_level,null);assert.equal(r.score,0);
 }
 const valid=await run(t,{eth:{ethusd:'2000',ethusd_timestamp:String(now/1000)}});
 assert.equal(valid.data.available,true);assert.equal(valid.signal,'neutral');assert.equal(valid.data.ethereum.eth_price_usd,2000);
});
test('signal builders reject nonfinite metrics even independently of the source admission',()=>{
 const f={...funding(Infinity),topLongShortRatio:{longAccount:Infinity},globalRatio:{longAccount:-1}} as unknown as BinanceAdvancedData;
 assert.deepEqual(buildSignals(f,Infinity,1,{trend:'bullish',change7d:Infinity},'medium'),[]);
});
test('source time and interval parsing rejects malformed dates and preserves true zero change',()=>{
 for(const date of [null,'','2026-02-30','2099-01-01',Infinity,0]) assert.equal(observationTime(date),null);
 const points=history().map(p=>({...p,totalLiquidityUSD:100}));
 assert.equal(sevenDayChange(points,p=>p.totalLiquidityUSD)?.delta_pct,0);
});


test('onchain: sub-sources fail independently; invalid optional source cannot erase valid funding',async t=>{
 const r=await run(t,{futures:funding(),whales:[{price:NaN}],tvl:{history:[{}]},eth:{ethusd:'Infinity'},gas:{ProposeGasPrice:'Infinity'}});
 assert.equal(r.signal,'bearish');assert.equal(r.data.availability,'partial');assert.equal(r.data.whales.count,null);
 assert.equal(r.data.defi.tvl_change_7d_pct,null);assert.equal(r.data.ethereum.eth_price_usd,null);
});
