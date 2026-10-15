import test, { before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import '../../test/register-test-loader.mjs';

// Explicit local Unix socket only: this suite cannot target a remote database.
const host = process.env.MIDAS_TEST_PG_SOCKET;
assert.ok(host?.startsWith('/private/tmp/midasquota-'), 'Set MIDAS_TEST_PG_SOCKET to the disposable local cluster');
const config = { host, port: 55439, database: `midasquota_${process.pid}` };
let pool;
before(async () => {
  const admin = new pg.Client({ ...config, database: 'postgres' });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${config.database}`);
  await admin.end();
  pool = new pg.Pool({ ...config, max: 30 });
  await pool.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
  END $$;
  CREATE SCHEMA auth; CREATE SCHEMA midas; CREATE PUBLICATION supabase_realtime;
  CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}');
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    'SELECT nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  GRANT USAGE ON SCHEMA auth TO authenticated, service_role;`);
  for (const file of ['001_initial_schema.sql', '007_trade_execution_intents.sql', '010_paper_trade_atomic_quota.sql', '010_paper_trade_atomic_quota.sql']) {
    await pool.query(readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), 'utf8'));
  }
  await pool.query('GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role, authenticated');
});
after(async () => { await pool?.end(); });
async function account({ used = 0, expires = 'future', plan = 'free', positions = 999999 } = {}) {
  const id = randomUUID();
  await pool.query('INSERT INTO auth.users(id) VALUES($1)', [id]);
  await pool.query(`UPDATE profiles SET plan=$2, daily_trades_used=$3,
    daily_trades_reset_at=CASE $4 WHEN 'future' THEN now()+interval '1 day' WHEN 'past' THEN now()-interval '1 day' END WHERE id=$1`, [id,plan,used,expires]);
  await pool.query('INSERT INTO trading_settings(user_id,max_concurrent_positions) VALUES($1,$2)', [id,positions]);
  return id;
}
function payload(user_id, patch = {}) {
  return { user_id, exchange:'paper', pair:'BTC/USDT', side:'buy', strategy:'test', is_paper_trade:true,
    status:'open', entry_price:100, quantity:1, quote_amount:100, stop_loss:90, take_profit:130, fees:0.1, ...patch };
}
async function execute(id, patch) {
  const c = await pool.connect();
  try { await c.query('SET ROLE service_role'); return (await c.query('SELECT * FROM execute_paper_trade_atomic($1)', [payload(id,patch)])).rows[0]; }
  finally { await c.query('RESET ROLE'); c.release(); }
}
async function state(id) {
  return (await pool.query(`SELECT daily_trades_used AS used,
    (SELECT count(*)::int FROM trades WHERE user_id=$1 AND status='open') AS open FROM profiles WHERE id=$1`,[id])).rows[0];
}
test('25 concurrent admissions: exactly three positions and three quota uses', async () => {
  const id=await account(); const results=await Promise.allSettled(Array.from({length:25},()=>execute(id)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,3);
  assert.deepEqual(await state(id),{used:3,open:3});
});
test('25 concurrent admissions at the last daily slot: exactly one persists', async () => {
  const id=await account({used:4}); const results=await Promise.allSettled(Array.from({length:25},()=>execute(id)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.deepEqual(await state(id),{used:5,open:1});
});
test('settings capacity and plan capacity both apply', async () => {
  const id=await account({plan:'pro',positions:1}); await execute(id); await assert.rejects(execute(id));
  assert.deepEqual(await state(id),{used:1,open:1});
});
test('failed INSERT rolls back the daily allowance', async () => {
  const id=await account(); await assert.rejects(execute(id,{strategy:null}));
  assert.deepEqual(await state(id),{used:0,open:0});
});
test('expired quota resets in admission; unknown expiry does not reopen exhausted quota', async () => {
  const id=await account({used:5,expires:'past'}); await execute(id); assert.equal((await state(id)).used,1);
  const other=await account({used:5,expires:'unknown'}); await assert.rejects(execute(other));
  assert.equal((await state(other)).used,5);
});
test('cron reset and concurrent admissions serialize on the same account row', async () => {
  const id=await account({used:5,expires:'past'});
  const results=await Promise.allSettled([
    pool.query("UPDATE profiles SET daily_trades_used=0,daily_trades_reset_at=clock_timestamp()+interval '24 hours' WHERE id=$1 AND daily_trades_reset_at<clock_timestamp()",[id]),
    ...Array.from({length:25},()=>execute(id)),
  ]);
  assert.equal(results.slice(1).filter(r=>r.status==='fulfilled').length,3);
  assert.deepEqual(await state(id),{used:3,open:3});
});
test('negative counter, non-finite amount, oversized amount and real execution fail closed', async () => {
  const bad=await account({used:-1}); await assert.rejects(execute(bad));
  for (const patch of [{quote_amount:'NaN'},{quote_amount:'Infinity'},{quote_amount:5000},{is_paper_trade:false},{quantity:0}]) {
    const id=await account(); await assert.rejects(execute(id,patch)); assert.deepEqual(await state(id),{used:0,open:0});
  }
});
test('closed trade cannot reopen or move to a different account', async () => {
  const id=await account(); const other=await account(); const trade=await execute(id);
  await pool.query("UPDATE trades SET status='closed' WHERE id=$1",[trade.id]);
  await assert.rejects(pool.query("UPDATE trades SET status='open' WHERE id=$1",[trade.id]));
  await assert.rejects(pool.query('UPDATE trades SET user_id=$2 WHERE id=$1',[trade.id,other]));
});
test('authenticated clients cannot call RPC, insert directly, or reset quota', async () => {
  const id=await account(); const c=await pool.connect();
  try {
    await c.query('SET ROLE authenticated'); await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);
    await assert.rejects(c.query('SELECT * FROM execute_paper_trade_atomic($1)',[payload(id)]),{code:'42501'});
    await assert.rejects(c.query(`INSERT INTO trades(user_id,exchange,pair,side,strategy,entry_price,quantity,stop_loss) VALUES($1,'paper','BTC/USDT','buy','test',100,1,90)`,[id]),{code:'42501'});
    await assert.rejects(c.query('UPDATE profiles SET daily_trades_used=100 WHERE id=$1',[id]),{code:'42501'});
    await assert.rejects(c.query("UPDATE profiles SET plan='ultra' WHERE id=$1",[id]),{code:'42501'});
    assert.equal((await c.query('DELETE FROM profiles WHERE id=$1 RETURNING id',[id])).rowCount,0);
    await assert.rejects(c.query('INSERT INTO profiles(id) VALUES($1)',[id]),{code:'42501'});
    assert.equal((await c.query("UPDATE profiles SET full_name='Allowed' WHERE id=$1 RETURNING id",[id])).rowCount,1);
  } finally { await c.query('RESET ROLE'); await c.query("RESET request.jwt.claim.sub"); c.release(); }
});
test('SQL plan limits exactly match the current canonical TypeScript constants', () => {
  const constants=readFileSync(new URL('../../src/lib/utils/constants.ts',import.meta.url),'utf8');
  const sql=readFileSync(new URL('../../supabase/migrations/010_paper_trade_atomic_quota.sql',import.meta.url),'utf8');
  for (const plan of ['free','pro','ultra']) {
    const section=constants.split(`  ${plan}: {`)[1];
    const daily=Number(section.match(/daily_trades: (\d+)/)[1]); const positions=Number(section.match(/max_positions: (\d+)/)[1]);
    assert.ok(sql.includes(`WHEN '${plan}' THEN daily_limit := ${daily}; position_limit := ${positions};`));
  }
});

for (const isolation of ['REPEATABLE READ', 'SERIALIZABLE']) {
  test(`${isolation}: stale concurrent snapshot aborts instead of admitting a fourth position`, async () => {
    const id = await account(); await execute(id); await execute(id);
    const c = await pool.connect();
    try {
      await c.query(`BEGIN ISOLATION LEVEL ${isolation}`);
      await c.query('SET LOCAL ROLE service_role');
      await c.query('SELECT * FROM profiles WHERE id=$1',[id]);
      await execute(id);
      await assert.rejects(c.query('SELECT * FROM execute_paper_trade_atomic($1)',[payload(id)]),{code:'40001'});
    } finally { await c.query('ROLLBACK'); c.release(); }
    assert.deepEqual(await state(id),{used:3,open:3});
  });
}
test('distinct accounts retain independent capacities', async () => {
  const a=await account(), b=await account();
  const all=await Promise.allSettled(Array.from({length:12},(_,i)=>execute(i%2?a:b)));
  assert.equal(all.filter(r=>r.status==='fulfilled').length,6);
  assert.deepEqual(await state(a),{used:3,open:3}); assert.deepEqual(await state(b),{used:3,open:3});
});

test('current paper engine persists and replays its durable receipt at the last quota slot', async () => {
  // The preceding tests intentionally cover the legacy 010 migration. This
  // consumer test must use the complete CURRENT migration chain and real engine.
  await pool.query('ALTER TABLE auth.users ADD COLUMN email text');
  for (const file of ['011_midas_m3_risk_hardening.sql', '20261011153000_atomic_paper_execution.sql',
    '20261011194000_atomic_paper_observation.sql', '20261012010000_paper_admission_guards.sql',
    '20261015121000_kraken_paper_sources.sql']) {
    await pool.query(readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), 'utf8'));
  }
  const id=await account({used:4});
  let sqlError;
  let loseResponse = true;
  const client={
    async rpc(name,args) {
      assert.equal(name,'midas_execute_paper_trade');
      const connection = await pool.connect();
      try {
        await connection.query('SET ROLE service_role');
        const result = await connection.query('SELECT public.midas_execute_paper_trade($1,$2,$3,$4,$5,$6) AS receipt',
          [args.p_user_id, args.p_operation_id, args.p_decision, args.p_quote_amount, args.p_daily_limit, args.p_max_positions]);
        if (loseResponse) { loseResponse = false; return {data:null,error:{message:'response lost after COMMIT'}}; }
        return {data:result.rows[0].receipt,error:null};
      } catch(error) {
        sqlError = error;
        return {data:null,error:{message:error.message,code:error.code}};
      } finally { await connection.query('RESET ROLE'); connection.release(); }
    },
  };
  const mocked = mock.module(new URL('../../src/lib/supabase/server.ts',import.meta.url).href,
    {namedExports:{createServiceClient:()=>client}});
  const {executePaperTrade}=await import('../../src/lib/trading/paper-trading-engine.ts');
  const decision={action:'buy',pair:'BTC/USDT',entry_price:100,stop_loss:90,take_profit:130,position_size_pct:1,
    strategy:'test',confidence:0.8,reasoning:'local',composite_score:0.75,risk_reward_ratio:3,agent_results:[],
    created_at:Date.now(),observed_at:Date.now(),price_source:'kraken_trades'};
  const options={operationId:randomUUID(),quoteAmount:100,dailyLimit:5,maxPositions:3};
  try {
    const lost=await executePaperTrade(decision,id,options);
    assert.equal(sqlError,undefined);
    assert.equal(lost.success,false); assert.equal(lost.state,'reconciliation_required');
    assert.equal(lost.operation_id,options.operationId);
    assert.deepEqual(await state(id),{used:5,open:1});
    const first=await executePaperTrade(decision,id,options);
    assert.equal(first.success,true); assert.ok(first.trade_id);
    assert.equal(first.operation_id,options.operationId); assert.equal(first.audit_status,'recorded');
    assert.deepEqual(await executePaperTrade(decision,id,options),first);
    const row=(await pool.query('SELECT * FROM trades WHERE id=$1',[first.trade_id])).rows[0];
    assert.equal(row.user_id,id); assert.equal(row.is_paper_trade,true);
    // Canonical SQL applies 0.05% simulated slippage then truncates quantity to
    // eight decimals; the persisted allocation is not the requested amount.
    assert.equal(first.executed_price,100.05); assert.equal(first.executed_quantity,0.99950024);
    assert.equal(row.quote_amount,'99.99999901'); assert.equal(Number(row.fees),first.fees);
    const second=await executePaperTrade(decision,id,{...options,operationId:randomUUID()});
    assert.equal(second.success,false); assert.equal(second.state,'reconciliation_required');
    assert.match(sqlError?.message ?? '',/daily limit reached/);
    assert.deepEqual(await state(id),{used:5,open:1});
    for (const table of ['trade_execution_intents','trade_audit_logs']) {
      assert.equal((await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id=$1`,[id])).rows[0].n,1);
    }
  }finally{mocked.restore();}
});
