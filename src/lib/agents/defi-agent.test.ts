// Offline fetch/bus mocks: no provider or Redis connection.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
let serial=0;
const last=Math.floor(Date.now()/86400000)*86400;
const chart=(step=10)=>Array.from({length:8},(_,i)=>({date:last-(7-i)*86400,tvl:100+i*step}));
const stable=(step=2)=>chart(step).map(p=>({date:String(p.date),totalCirculatingUSD:{peggedUSD:p.tvl}}));
async function run(t:TestContext,tvl:unknown,coins:unknown){
  const calls:unknown[]=[];
  t.mock.module('./agent-bus',{namedExports:{publishSignal:async(s:unknown)=>{calls.push(s);},publishHeartbeat:async(s:unknown)=>{calls.push(s);}}});
  t.mock.method(globalThis,'fetch',async(url:string | URL | Request)=>{
    if(tvl==='ERROR') throw new Error('synthetic outage');
    return Response.json(String(url).includes('historicalChainTvl')?tvl:coins);
  });
  const {analyzeDefi}=await import(`./defi-agent.ts?fixture=${++serial}`);
  try { return {result:await analyzeDefi('ETH/USDT'),calls}; } finally { t.mock.reset(); }
}
test('defi: outage, empty and missing values are unavailable without positive confidence/publication',async t=>{
  for(const input of ['ERROR',[],chart().map(p=>({date:p.date}))]) {
    const {result,calls}=await run(t,input,[]);
    assert.equal(result.data.available,false); assert.equal(result.confidence,0);
    assert.equal(result.data.tvl_delta_pct,null); assert.deepEqual(calls,[]);
  }
});
for(const [step,signal] of [[10,'bullish'],[-10,'bearish'],[0,'neutral']] as const){
  test(`defi: nominal ${signal} keeps exact seven-day interval and source`,async t=>{
    const {result,calls}=await run(t,chart(step),stable(step));
    assert.equal(result.signal,signal); assert.equal(result.data.available,true);
    assert.equal(result.data.availability,'available'); assert.deepEqual(calls,[]);
    assert.equal(result.data.tvl_delta_pct,step*7);
    const sources=result.data.sources as Array<Record<string,unknown>>;
    assert.equal(sources[0].observed_at,new Date(last*1000).toISOString());
    assert.equal(sources[0].period_start,new Date((last-7*86400)*1000).toISOString());
    assert.match(String(sources[0].source),/llama.fi/);
  });
}
test('defi: duplicate/missing/future/unordered dates and non-finite/absent/conflicting amounts rejected',async t=>{
  const badCharts=[chart().map(p=>({...p,date:last})),chart().reverse(),chart().map(p=>({...p,date:p.date+864000})),
    chart().map(p=>({tvl:p.tvl})),chart().map(p=>({...p,tvl:NaN})),chart().map(p=>({...p,tvl:Infinity})),
    chart().map(p=>({...p,tvl:-1})),chart().map(p=>({...p,totalLiquidityUSD:900})),
    chart().map((p,i)=>i===7?{date:p.date}:p),chart().map(p=>({...p,date:p.date-7*86400})) .slice(1)];
  for(const input of badCharts) {
    const {result}=await run(t,input,[]);
    assert.equal(result.data.available,false); assert.equal(result.confidence,0);
  }
});
test('defi: partial valid TVL survives invalid stablecoin dates, no fictitious zero',async t=>{
  const coins=stable().map(p=>({...p,date:String(last)}));
  const {result}=await run(t,chart(),coins);
  assert.equal(result.data.availability,'partial'); assert.equal(result.data.stablecoins_delta_pct,null);
  assert.equal(result.data.tvl_delta_pct,70); assert.equal(result.signal,'bullish');
});
