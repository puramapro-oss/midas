// Real multi-session lock tests. Only run against an explicitly disposable DB.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prepareSchema } from './schema.mjs';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

const connectionString = process.env.TEST_DATABASE_URL;
assert.equal(process.env.MIDAS_TEST_DATABASE_IS_DISPOSABLE, 'true', 'Disposable database opt-in required');
const url = new URL(connectionString);
assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) && !url.search && !url.hash && !url.password &&
  ['5643', '5743'].includes(url.port) && ['localhost', '127.0.0.1'].includes(url.hostname) &&
  url.pathname === '/midas_ci', 'Only the local disposable CI database is allowed');
const admin = new pg.Client({ connectionString });
const decision = { action: 'buy', pair: 'BTC/USDT', entry_price: 100, stop_loss: 95, take_profit: 110,
  position_size_pct: 1, confidence: 0.8, composite_score: 0, risk_reward_ratio: 2,
  strategy: 'manual', reasoning: 'Disposable CI test', agent_results: [] };
const sql = 'SELECT public.midas_execute_paper_trade($1, $2, $3, 100, $4, 3) AS receipt';

before(async () => {
  await admin.connect();
  await prepareSchema(sql => admin.query(sql));
});
after(() => admin.end());

async function compete(sameOperation) {
  const user = randomUUID(); const operation = randomUUID();
  await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [user]);
  await admin.query('INSERT INTO public.profiles(id) VALUES ($1)', [user]);
  await admin.query('INSERT INTO public.trading_settings(user_id) VALUES ($1)', [user]);
  const first = new pg.Client({ connectionString });
  const second = new pg.Client({ connectionString });
  await Promise.all([first.connect(), second.connect()]);
  const request = { ...decision, created_at: Date.now(), observed_at: Date.now(), price_source: 'kraken_trades' };
  let pending;
  try {
    await first.query('BEGIN');
    const committed = (await first.query(sql, [user, operation, JSON.stringify(request), 1])).rows[0].receipt;
    pending = second.query(sql, [user, sameOperation ? operation : randomUUID(), JSON.stringify(request), 1])
      .then(result => ({ result }), error => ({ error }));
    // Prove that the second PostgreSQL session actually waits on a lock while
    // the first transaction remains open, rather than just running serially.
    let waiting = false;
    const deadline = Date.now() + 3000;
    while (!waiting && Date.now() < deadline) {
      const activity = await admin.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1', [second.processID]);
      waiting = activity.rows[0]?.wait_event_type === 'Lock';
      if (!waiting) await delay(10);
    }
    assert.equal(waiting, true, 'Second session must wait for the account lock');
    await first.query('COMMIT');
    const result = await pending;
    if (sameOperation) {
      assert.equal(result.error, undefined);
      assert.deepEqual(result.result.rows[0].receipt, committed);
    } else {
      assert.match(result.error?.message ?? '', /daily limit reached/);
    }
    const count = await admin.query('SELECT count(*)::int AS n FROM public.trades WHERE user_id=$1', [user]);
    assert.equal(count.rows[0].n, 1);
  } finally {
    await first.query('ROLLBACK');
    if (pending) await pending;
    await Promise.all([first.end(), second.end()]);
  }
}

test('two PostgreSQL sessions replay one operation after a real row-lock wait', () => compete(true));
test('two distinct operations compete atomically for the final daily quota slot', () => compete(false));

test('two PostgreSQL closing requests charge one exit fee and preserve the first close', async () => {
  const user = randomUUID();
  await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [user]);
  await admin.query('INSERT INTO public.profiles(id) VALUES ($1)', [user]);
  await admin.query('INSERT INTO public.trading_settings(user_id) VALUES ($1)', [user]);
  const request = { ...decision, created_at: Date.now(), observed_at: Date.now(), price_source: 'kraken_trades' };
  const opened = (await admin.query(sql, [user, randomUUID(), JSON.stringify(request), 5])).rows[0].receipt;
  const first = new pg.Client({ connectionString }); const second = new pg.Client({ connectionString });
  await Promise.all([first.connect(), second.connect()]);
  const closeSql = 'SELECT public.midas_apply_paper_observation($1,$2,$3,clock_timestamp(),true) AS receipt';
  let pending;
  try {
    await first.query('BEGIN');
    const original = (await first.query(closeSql, [user, opened.trade_id, 110])).rows[0].receipt;
    pending = second.query(closeSql, [user, opened.trade_id, 120]).then(result => ({ result }), error => ({ error }));
    let waiting = false; const deadline = Date.now() + 3000;
    while (!waiting && Date.now() < deadline) {
      waiting = (await admin.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1', [second.processID])).rows[0]?.wait_event_type === 'Lock';
      if (!waiting) await delay(10);
    }
    assert.equal(waiting, true); await first.query('COMMIT');
    const replay = await pending; assert.equal(replay.error, undefined);
    assert.deepEqual(replay.result.rows[0].receipt.trade, original.trade);
    assert.equal(replay.result.rows[0].receipt.replayed, true);
    const audits = await admin.query("SELECT count(*)::int AS n FROM public.trade_audit_logs WHERE user_id=$1 AND action='paper_closed'", [user]);
    assert.equal(audits.rows[0].n, 1);
  } finally {
    await first.query('ROLLBACK'); if (pending) await pending;
    await Promise.all([first.end(), second.end()]);
  }
});

async function account() {
  const user = randomUUID();
  await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [user]);
  await admin.query('INSERT INTO public.profiles(id) VALUES ($1)', [user]);
  await admin.query('INSERT INTO public.trading_settings(user_id) VALUES ($1)', [user]);
  return user;
}
function request(pair = 'BTC/USDT') {
  return { ...decision, pair, created_at: Date.now(), observed_at: Date.now(), price_source: 'kraken_trades' };
}
async function open(client, user, operation = randomUUID(), quote = 100, intent = request()) {
  return (await client.query('SELECT public.midas_execute_paper_trade($1,$2,$3,$4,5,3) AS receipt',
    [user, operation, JSON.stringify(intent), quote])).rows[0].receipt;
}
async function waitForLock(client) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if ((await admin.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1', [client.processID])).rows[0]?.wait_event_type === 'Lock') return;
    await delay(10);
  }
  assert.fail('Second connection did not wait on the real PostgreSQL account lock');
}
async function race(user, firstWork, secondWork, finish = 'COMMIT') {
  const first = new pg.Client({ connectionString }); const second = new pg.Client({ connectionString });
  await Promise.all([first.connect(), second.connect()]);
  let pending; let firstClosed = false;
  try {
    await first.query('BEGIN');
    const original = await firstWork(first);
    pending = secondWork(second).then(value => ({ value }), error => ({ error }));
    await waitForLock(second);
    if (finish === 'DISCONNECT') { await first.end(); firstClosed = true; }
    else await first.query(finish);
    return { original, contender: await pending };
  } finally {
    if (!firstClosed) { await first.query('ROLLBACK'); await first.end(); }
    if (pending) await pending;
    await second.end();
  }
}
async function history(user, pnl, fees, days = 31) {
  await admin.query(`INSERT INTO public.trades(user_id,exchange,pair,side,type,strategy,stop_loss,entry_price,exit_price,quantity,quote_amount,
    status,is_paper_trade,pnl,pnl_basis,fees,created_at,closed_at)
    VALUES($1,'paper','ETH/USDT','buy','market','manual',95,100,100,1,100,'closed',true,$2,'gross',$3,
      clock_timestamp()-make_interval(days => $4::int)-interval '1 hour',clock_timestamp()-make_interval(days => $4::int))`, [user, pnl, fees, days]);
}

test('concurrent allocations cannot both spend the final available capital including fees', async () => {
  const user = await account(); await history(user, -9900, 0);
  const result = await race(user, client => open(client, user, randomUUID(), 50), client => open(client, user, randomUUID(), 50));
  assert.match(result.contender.error?.message ?? '', /Insufficient paper capital/);
  assert.equal((await admin.query("SELECT count(*)::int n FROM public.trades WHERE user_id=$1 AND status='open'", [user])).rows[0].n, 1);
});
test('concurrent allocations cannot both spend the final pair exposure budget', async () => {
  const user = await account(); const prior = await open(admin, user);
  await admin.query('UPDATE public.trades SET quantity=19,quote_amount=1900 WHERE id=$1', [prior.trade_id]);
  const result = await race(user, client => open(client, user), client => open(client, user));
  assert.match(result.contender.error?.message ?? '', /pair exposure limit/);
});
test('a close exhausting a realized loss budget blocks an opening that waited on the same account', async () => {
  const user = await account(); const prior = await open(admin, user);
  await admin.query('UPDATE public.trading_settings SET daily_loss_limit_usd=1 WHERE user_id=$1', [user]);
  const result = await race(user, client => client.query('SELECT public.midas_apply_paper_observation($1,$2,90,clock_timestamp(),true)', [user, prior.trade_id]), client => open(client, user));
  assert.match(result.contender.error?.message ?? '', /realized loss budget/);
});
test('a stale REPEATABLE READ admission aborts instead of spending the old account snapshot', async () => {
  const user = await account(); const stale = new pg.Client({ connectionString }); await stale.connect();
  try {
    await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await stale.query('SELECT id FROM public.profiles WHERE id=$1', [user]);
    await open(admin, user);
    await assert.rejects(open(stale, user), error => error.code === '40001');
    await stale.query('ROLLBACK');
  } finally { await stale.end(); }
});
for (const field of ['created_at', 'observed_at']) {
  test(`admission refuses ${field} that expires while waiting for the account lock`, async () => {
    const user = await account();
    const first = new pg.Client({ connectionString }); const second = new pg.Client({ connectionString });
    await Promise.all([first.connect(), second.connect()]); let pending;
    try {
      await first.query('BEGIN');
      await first.query('SELECT id FROM public.profiles WHERE id=$1 FOR UPDATE', [user]);
      const intent = request(); intent[field] -= field === 'created_at' ? 9000 : 119000;
      pending = open(second, user, randomUUID(), 100, intent).then(value => ({ value }), error => ({ error }));
      await waitForLock(second); await delay(1100); await first.query('COMMIT');
      const result = await pending;
      assert.match(result.error?.message ?? '', field === 'created_at' ? /stale paper decision/ : /stale paper price evidence/);
      assert.equal((await admin.query('SELECT count(*)::int n FROM public.trades WHERE user_id=$1', [user])).rows[0].n, 0);
    } finally {
      await first.query('ROLLBACK'); if (pending) await pending;
      await Promise.all([first.end(), second.end()]);
    }
  });
}
test('disconnect before COMMIT rolls back operation, audit and receipt; the waiting same UUID can recover once', async () => {
  const user = await account(); const operation = randomUUID(); const intent = request();
  const result = await race(user, client => open(client, user, operation, 100, intent), client => open(client, user, operation, 100, intent), 'DISCONNECT');
  assert.equal(result.contender.error, undefined);
  assert.notEqual(result.contender.value.trade_id, result.original.trade_id, 'Aborted trade identity must not survive');
  const state = (await admin.query(`SELECT
    (SELECT count(*)::int FROM public.trades WHERE user_id=$1) trades,
    (SELECT count(*)::int FROM public.trade_audit_logs WHERE user_id=$1) audits,
    (SELECT count(*)::int FROM public.trade_execution_intents WHERE user_id=$1) intents`, [user])).rows[0];
  assert.deepEqual(state, { trades: 1, audits: 1, intents: 1 });
});
test('a committed receipt is recoverable over a new connection after the response is discarded', async () => {
  const user = await account(); const operation = randomUUID(); const intent = request();
  const lost = new pg.Client({ connectionString }); await lost.connect();
  await open(lost, user, operation, 100, intent); // Deliberately do not retain the response.
  await lost.end();
  const persisted = (await admin.query('SELECT exchange_response FROM public.trade_execution_intents WHERE idempotency_key=$1', [operation])).rows[0].exchange_response;
  assert.deepEqual(await open(admin, user, operation, 100, intent), persisted);
});
test('concurrent observations cannot move a trailing stop backwards or overwrite a newer observation', async () => {
  const user = await account(); const opened = await open(admin, user);
  await admin.query('UPDATE public.trades SET trailing_stop_pct=2 WHERE id=$1', [opened.trade_id]);
  const newer = new Date(); const older = new Date(newer.getTime() - 1000);
  const result = await race(user,
    client => client.query('SELECT public.midas_apply_paper_observation($1,$2,105,$3,false) AS receipt', [user, opened.trade_id, newer]),
    client => client.query('SELECT public.midas_apply_paper_observation($1,$2,104,$3,false) AS receipt', [user, opened.trade_id, older]));
  assert.match(result.contender.error?.message ?? '', /Out-of-order/);
  const saved = (await admin.query('SELECT stop_loss,current_price FROM public.trades WHERE id=$1', [opened.trade_id])).rows[0];
  assert.equal(Number(saved.stop_loss), 102.9); assert.equal(Number(saved.current_price), 105);
});
test('an audit failure on real PostgreSQL rolls back all execution effects', async () => {
  const user = await account();
  await admin.query(`CREATE FUNCTION public.reject_pg_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected audit failure'; END $$;
    CREATE TRIGGER reject_pg_audit BEFORE INSERT ON public.trade_audit_logs FOR EACH ROW EXECUTE FUNCTION public.reject_pg_audit()`);
  try {
    await assert.rejects(open(admin, user), /injected audit failure/);
    for (const table of ['trades', 'trade_audit_logs', 'trade_execution_intents']) {
      assert.equal((await admin.query(`SELECT count(*)::int n FROM public.${table} WHERE user_id=$1`, [user])).rows[0].n, 0);
    }
    assert.equal((await admin.query('SELECT daily_trades_used FROM public.profiles WHERE id=$1', [user])).rows[0].daily_trades_used, 0);
  } finally { await admin.query('DROP TRIGGER reject_pg_audit ON public.trade_audit_logs; DROP FUNCTION public.reject_pg_audit()'); }
});
test('real PostgreSQL roles, account RLS and obsolete/new RPC privileges prevent direct or cross-account mutations', async () => {
  const a = await account(); const b = await account(); const opened = await open(admin, a);
  const newer = 'public.midas_execute_paper_trade(uuid,uuid,jsonb,numeric,integer,integer)';
  const observation = 'public.midas_apply_paper_observation(uuid,uuid,numeric,timestamptz,boolean)';
  const old = 'public.execute_paper_trade_atomic(jsonb)';
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const priv = (await admin.query('SELECT has_function_privilege($1,$2,\'EXECUTE\') admission,has_function_privilege($1,$3,\'EXECUTE\') observation,has_function_privilege($1,$4,\'EXECUTE\') old', [role, newer, observation, old])).rows[0];
    assert.deepEqual(priv, { admission: role === 'service_role', observation: role === 'service_role', old: false });
  }
  await assert.rejects(admin.query('SELECT public.midas_apply_paper_observation($1,$2,100,clock_timestamp(),true)', [b, opened.trade_id]), /unavailable/);
  await admin.query('SET ROLE authenticated');
  try {
    await admin.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [b]);
    assert.equal((await admin.query('SELECT id FROM public.trades WHERE id=$1', [opened.trade_id])).rowCount, 0);
    await admin.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [a]);
    assert.equal((await admin.query('SELECT id FROM public.trades WHERE id=$1', [opened.trade_id])).rowCount, 1);
    assert.equal((await admin.query("UPDATE public.trades SET status='closed' WHERE id=$1", [opened.trade_id])).rowCount, 0);
    for (const patch of ["role='super_admin'", "plan='ultra'", 'daily_trades_used=0']) {
      await assert.rejects(admin.query(`UPDATE public.profiles SET ${patch} WHERE id=$1`, [a]), /service|privileged|permission|protected/i);
    }
    await assert.rejects(open(admin, a), /permission denied/);
    await assert.rejects(admin.query('SELECT public.midas_apply_paper_observation($1,$2,100,clock_timestamp(),true)', [a, opened.trade_id]), /permission denied/);
    assert.equal((await admin.query("UPDATE public.trade_execution_intents SET status='failed' WHERE user_id=$1", [a])).rowCount, 0);
    assert.equal((await admin.query("DELETE FROM public.trade_audit_logs WHERE user_id=$1", [a])).rowCount, 0);
    assert.equal((await admin.query('UPDATE public.system_settings SET trading_halted=false')).rowCount, 0);
  } finally { await admin.query('RESET ROLE'); await admin.query("SELECT set_config('request.jwt.claim.sub','',false)"); }
  await admin.query('SET ROLE anon');
  try { assert.equal((await admin.query('SELECT id FROM public.trades')).rowCount, 0); await assert.rejects(open(admin, a), /permission denied/); }
  finally { await admin.query('RESET ROLE'); }
});
