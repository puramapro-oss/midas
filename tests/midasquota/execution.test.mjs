// Direct execution of working-tree sources with import-only dependency substitution.
// No source logic transformed; external IO replaced by deterministic local fakes.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
// Logique pure (0 IO réseau/DB, cf en-tête du fichier source) : import direct,
// pas besoin de la substitution `source()` ni d'un fake — ajoutée à
// pre-trade-simulation.ts par M3, absente des fixtures de ce fichier écrit
// avant cette dépendance.
import {
  checkKillSwitch,
  checkDecisionLatency,
  checkPriceStaleness,
  checkIdempotencyResult,
} from '../../src/lib/trading/execution-gates.ts';
import { computeDrawdown } from '../../src/lib/trading/drawdown.ts';
import {
  MAX_DRAWDOWN_PCT,
  MAX_DAILY_DRAWDOWN_PCT,
  MAX_WEEKLY_DRAWDOWN_PCT,
} from '../../src/lib/constants/risk.ts';
const riskLevelsBindings = { MAX_DRAWDOWN_PCT, MAX_DAILY_DRAWDOWN_PCT, MAX_WEEKLY_DRAWDOWN_PCT };
const notHalted = { trading_halted: false, halted_reason: null };
const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
let serial = 0;
async function source(file, bindings) {
  const key = `__r4_${serial++}`;
  globalThis[key] = bindings;
  let js = stripTypeScriptTypes(readFileSync(`${root}/${file}`, 'utf8'));
  js = js.replace(/^import\s+\{([^}]+)\}\s+from\s+['"][^'"]+['"];?\s*$/gm,
    (_, names) => `const {${names}} = globalThis[${JSON.stringify(key)}];`);
  assert.ok(!/^import\s/m.test(js), 'all external imports must be substituted');
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
}
function db(respond) {
  const answer = state => {
    const result = respond(state);
    return Array.isArray(result?.data) ? {count:result.data.length,...result} : result;
  };
  return { rpc(name,args) {
    assert.equal(name,'execute_paper_trade_atomic');
    return {single:()=>Promise.resolve().then(()=>answer({table:'trades',patch:args.p_trade,filters:[]}))};
  }, from(table) {
    const state = { table, filters: [] };
    const q = {};
    for (const method of ['select', 'eq', 'lt', 'gte', 'limit', 'order', 'update', 'insert']) {
      q[method] = (...args) => { state.filters.push([method, ...args]); if (method === 'insert' || method === 'update') state.patch = args[0]; return q; };
    }
    q.single = q.maybeSingle = () => Promise.resolve().then(() => answer(state));
    q.then = (resolve, reject) => Promise.resolve().then(() => answer(state)).then(resolve, reject);
    return q;
  } };
}
const decision = { action:'buy', pair:'BTC/USDT', entry_price:100, stop_loss:90, take_profit:130,
  confidence:0.8, composite_score:75, position_size_pct:1, strategy:'test', reasoning:'test',
  agent_results:[{}], risk_reward_ratio:3, approved_by_shield:false };
async function paper(respond) {
  return source('src/lib/trading/paper-trading-engine.ts', { createServiceClient: () => db(respond) });
}
test('control: successful paper insert returns its persisted ID', async () => {
  const m = await paper(s => s.table === 'trading_settings' ? {data:{paper_capital:10000}} : {data:{id:'paper-1'}});
  assert.equal((await m.executePaperTrade(decision,'user-1')).trade_id,'paper-1');
});
test('paper must not report success when persistence returns no row', async () => {
  const m = await paper(s => s.table === 'trading_settings' ? {data:{paper_capital:10000}} : {data:null,error:null});
  assert.equal((await m.executePaperTrade(decision,'user-1')).success,false);
});
test('paper must fail closed when capital settings cannot be read', async () => {
  let inserts=0;
  const m = await paper(s => s.table === 'trading_settings' ? {data:null,error:{message:'read unavailable'}} : (inserts++,{data:{id:'paper-1'}}));
  const result = await m.executePaperTrade(decision,'user-1');
  assert.equal(result.success,false);
  assert.equal(inserts,0);
});
test('paper must reject NaN before persistence (direct internal caller)', async () => {
  let inserts=0;
  const m = await paper(s => s.table === 'trading_settings' ? {data:{paper_capital:10000}} : (inserts++,{data:{id:'paper-1'}}));
  const result = await m.executePaperTrade(decision,'user-1',NaN);
  assert.equal(result.success,false);
  assert.equal(inserts,0);
});
for (const failTable of ['trading_settings','open','closed']) {
  test(`simulation must fail closed on unavailable ${failTable}`, async () => {
    const m = await source('src/lib/trading/pre-trade-simulation.ts', {
      createServiceClient: () => db(s => {
        if (s.table === 'system_settings') return {data:notHalted};
        if (s.table === 'profiles') return {data:{plan:'free'}};
        if (s.table === 'exchange_connections') return {data:{is_active:true}};
        if (s.table === 'trading_settings') return failTable === s.table ? {data:null,error:{message:'read failed'}} : {data:{capital_usd:10000}};
        const status = s.filters.find(f => f[0] === 'eq' && f[1] === 'status')?.[2];
        return status === failTable ? {data:null,error:{message:'read failed'}} : {data:[]};
      }),
      RiskManager: (await source('src/lib/trading/risk-manager.ts', { ...(await source('src/lib/trading/risk-levels.ts', riskLevelsBindings)), computeDrawdown })).RiskManager,
      fetchKlines: async () => [{timestamp:1,close:100},{timestamp:2,close:100}],
      checkKillSwitch, checkDecisionLatency, checkPriceStaleness, checkIdempotencyResult,
      checkIdempotency: async () => false, clearIdempotency: async () => {},
    });
    assert.equal((await m.simulate(decision,'user-1')).passed,false);
  });
}
test('executor must present explicit quote amount to its risk validation boundary', async () => {
  let shieldArgs;
  const m = await source('src/lib/trading/trade-executor.ts', {
    createServiceClient: () => db(() => ({error:null})),
    simulate: async (...args) => { shieldArgs=args; return {passed:true}; },
    executePaperTrade: async () => ({success:true,trade_id:'paper-1'}),
    checkIdempotency: async () => false, clearIdempotency: async () => {},
  });
  await m.executeTrade(decision,'user-1',{quoteAmount:5000});
  assert.ok(JSON.stringify(shieldArgs).includes('5000'), '5000 override absent from Shield input; only 1 percent decision passed');
});
test('executor must not log paper_executed when insert failed', async () => {
  const actions=[];
  const m = await source('src/lib/trading/trade-executor.ts', {
    createServiceClient: () => db(s => (actions.push(s.patch.action),{error:null})),
    simulate: async () => ({passed:true}),
    executePaperTrade: async () => ({success:false,trade_id:null,error:'insert rejected'}),
    checkIdempotency: async () => false, clearIdempotency: async () => {},
  });
  assert.equal((await m.executeTrade(decision,'user-1')).success,false);
  assert.ok(!actions.includes('paper_executed'));
});
test('audit transport failure after insert must preserve evidence of created trade', async () => {
  const m = await source('src/lib/trading/trade-executor.ts', {
    createServiceClient: () => db(() => { throw new Error('synthetic audit transport failure'); }),
    simulate: async () => ({passed:true}),
    executePaperTrade: async () => ({success:true,trade_id:'persisted-paper-1'}),
    checkIdempotency: async () => false, clearIdempotency: async () => {},
  });
  const result = await m.executeTrade(decision,'user-1');
  assert.equal(result.trade_id,'persisted-paper-1', 'persisted trade identity lost; route skips quota enforcement');
});
test('control: reset rejects missing credentials without database access', async () => {
  const m = await source('src/app/api/cron/reset-counters/route.ts', {
    NextResponse:{json:(body,init={})=>({body,status:init.status??200})},
    createClient:()=>{throw new Error('must not reach database');},
  });
  const response=await m.GET(new Request('http://localhost/test'));
  assert.equal(response.status,401);
});
test('reset must not reopen unexpired trade quota after filtered reset failure', async () => {
  // Synthetic credential only, set inside this isolated test process.
  process.env.CRON_SECRET='synthetic-local-test-only';
  let writes=0; let used=4;
  const m = await source('src/app/api/cron/reset-counters/route.ts', {
    NextResponse:{json:(body,init={})=>({body,status:init.status??200})},
    createClient:()=>db(s=>{
      writes++;
      if (s.filters.some(f=>f[0]==='lt')) return {data:null,error:{message:'synthetic read timeout'}};
      used=s.patch.daily_trades_used;
      return {data:[{id:'unexpired-user'}],error:null};
    }),
  });
  try {
    const response=await m.GET(new Request('http://localhost/test',{headers:{authorization:'Bearer synthetic-local-test-only'}}));
    assert.equal(used,4,`unexpired quota reset, writes=${writes}, HTTP=${response.status}`);
  } finally { delete process.env.CRON_SECRET; }
});
test('full real Shield and paper pipeline must reject oversized quote override', async () => {
  const inserted=[];
  const client=db(s=> {
    if (s.table==='system_settings') return {data:notHalted};
    if (s.table==='profiles') return {data:{plan:'free'}};
    if (s.table==='trading_settings') return {data:{capital_usd:10000,paper_capital:10000}};
    if (s.table==='exchange_connections') return {data:{is_active:true}};
    if (s.table==='trades' && s.patch) {inserted.push(s.patch);return {data:{id:'paper-oversized'}};}
    return {data:[],error:null};
  });
  const {RiskManager}=await source('src/lib/trading/risk-manager.ts',{ ...(await source('src/lib/trading/risk-levels.ts',riskLevelsBindings)), computeDrawdown });
  const {simulate}=await source('src/lib/trading/pre-trade-simulation.ts',{
    createServiceClient:()=>client,RiskManager,
    fetchKlines:async()=>[{timestamp:Date.now()-60000,close:100},{timestamp:Date.now(),close:100}],
    checkKillSwitch, checkDecisionLatency, checkPriceStaleness, checkIdempotencyResult,
    checkIdempotency: async () => false, clearIdempotency: async () => {},
  });
  const {executePaperTrade}=await source('src/lib/trading/paper-trading-engine.ts',{createServiceClient:()=>client});
  const {executeTrade}=await source('src/lib/trading/trade-executor.ts',{createServiceClient:()=>client,simulate,executePaperTrade,checkIdempotency:async()=>false,clearIdempotency:async()=>{}});
  const result=await executeTrade(decision,'user-1',{quoteAmount:5000});
  assert.equal(result.success,false,`Shield accepted ${inserted[0]?.quote_amount} on capital 10000 with declared position size 1%`);
});

const routeBody={pair:'BTC/USDT',side:'buy',strategy:'test',entryPrice:100,positionSizePct:1,
  stopLoss:90,takeProfit:130,isPaperTrade:true,exchangeConnectionId:'11111111-1111-4111-8111-111111111111'};
for(const scenario of ['unauthenticated','real-order','count-error','count-null','quota','no-id','audit-warning']) {
  test(`HTTP execution boundary: ${scenario}`, async()=>{
    let executions=0,reads=0;
    const client=db(s=>{reads++;
      if(s.table==='profiles')return {data:{id:'user-1',plan:'free'}};
      if(s.table==='exchange_connections')return {data:{id:routeBody.exchangeConnectionId,is_active:true}};
      return scenario==='count-error'?{error:{message:'unavailable'},count:0}:scenario==='count-null'?{count:null}:{count:0};
    });
    client.auth={getUser:async()=>({data:{user:scenario==='unauthenticated'?null:{id:'user-1'}}})};
    const {PLAN_LIMITS}=await source('src/lib/utils/constants.ts',{});
    const m=await source('src/app/api/trade/execute/route.ts',{
      z,PLAN_LIMITS,cookies:async()=>({getAll:()=>[]}),createServerClient:()=>client,
      NextResponse:{json:(body,init={})=>({body,status:init.status??200})},
      executeTrade:async()=>{executions++;return scenario==='quota'?{success:false,quota_exceeded:true,error:'quota'}:
        {success:true,trade_id:scenario==='no-id'?null:'persisted-id',audit_error:'Execution persisted; audit unavailable'};},
    });
    const response=await m.POST(new Request('http://localhost/test',{method:'POST',body:JSON.stringify({...routeBody,isPaperTrade:scenario!=='real-order'})}));
    assert.equal(response.status,{unauthenticated:401,'real-order':403,'count-error':503,'count-null':503,quota:429,'no-id':400,'audit-warning':201}[scenario]);
    if(['unauthenticated','real-order'].includes(scenario))assert.equal(reads,0);
    if(['unauthenticated','real-order','count-error','count-null'].includes(scenario))assert.equal(executions,0);
    if(scenario==='audit-warning')assert.equal(response.body.trade.id,'persisted-id');
  });
}

test('executor freezes the quote validated by Shield through persistence', async () => {
  let amount;
  const m=await source('src/lib/trading/trade-executor.ts',{
    createServiceClient:()=>db(()=>({error:null})),
    simulate:async()=>({passed:true,quote_amount:100}),
    executePaperTrade:async(_d,_u,quote)=>{amount=quote;return {success:true,trade_id:'one'};},
    checkIdempotency:async()=>false,clearIdempotency:async()=>{},
  });
  assert.equal((await m.executeTrade(decision,'user-1',{quoteAmount:90})).success,true);
  assert.equal(amount,100);
});
test('missing atomic RPC fails closed without any fallback direct insert', async () => {
  let calls=0;
  const m=await paper(s=>s.table==='trading_settings'?{data:{paper_capital:10000}}:(calls++,{data:null,error:{code:'PGRST202',message:'RPC missing'}}));
  assert.equal((await m.executePaperTrade(decision,'user-1')).success,false);
  assert.equal(calls,1);
});
for (const failure of ['truncated','invalid-pnl','invalid-limit']) {
  test(`Shield rejects ${failure} risk evidence`, async () => {
    const {RiskManager}=await source('src/lib/trading/risk-manager.ts',{ ...(await source('src/lib/trading/risk-levels.ts',riskLevelsBindings)), computeDrawdown });
    const m=await source('src/lib/trading/pre-trade-simulation.ts',{
      createServiceClient:()=>db(s=>{
        if(s.table==='system_settings')return {data:notHalted};
        if(s.table==='profiles')return {data:{plan:'free'}};
        if(s.table==='trading_settings')return {data:{paper_capital:10000,...(failure==='invalid-limit'?{daily_loss_limit_usd:NaN}:{})}};
        if(s.table==='exchange_connections')return {data:{is_active:true}};
        const closed=s.filters.some(f=>f[0]==='eq'&&f[2]==='closed');
        return closed?(failure==='truncated'?{data:[],count:1001}:failure==='invalid-pnl'?{data:[{pnl:'NaN',closed_at:new Date().toISOString()}]}:{data:[]}):{data:[]};
      }),RiskManager,fetchKlines:async()=>[{timestamp:Date.now()-60000,close:100},{timestamp:Date.now(),close:100}],
      checkKillSwitch, checkDecisionLatency, checkPriceStaleness, checkIdempotencyResult,
      checkIdempotency: async () => false, clearIdempotency: async () => {},
    });
    assert.equal((await m.simulate(decision,'user-1')).passed,false);
  });
}
test('cron uses independent expiry predicates for questions and trades', async () => {
  process.env.CRON_SECRET='synthetic-local-test-only'; const writes=[];
  const m=await source('src/app/api/cron/reset-counters/route.ts',{
    NextResponse:{json:(body,init={})=>({body,status:init.status??200})},
    createClient:()=>db(s=>{writes.push(s);return {data:[{id:'same'}]};}),
  });
  try {
    const r=await m.GET(new Request('http://localhost/test',{headers:{authorization:'Bearer synthetic-local-test-only'}}));
    assert.equal(r.status,200); assert.equal(r.body.updated,1);
    assert.equal(writes.length,2);
    for(const [i,counter] of ['questions','trades'].entries()) {
      assert.ok(writes[i].filters.some(f=>f[0]==='lt'&&f[1]===`daily_${counter}_reset_at`));
      assert.deepEqual(Object.keys(writes[i].patch).sort(),[`daily_${counter}_reset_at`,`daily_${counter}_used`]);
    }
  }finally{delete process.env.CRON_SECRET;}
});
