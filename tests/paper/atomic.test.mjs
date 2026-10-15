import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prepareSchema, migration, additive, krakenPaperSources } from './schema.mjs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const decision = { action: 'buy', pair: 'BTC/USDT', entry_price: 100, stop_loss: 95, take_profit: 110,
  position_size_pct: 1, confidence: 0.8, composite_score: 0, risk_reward_ratio: 2,
  strategy: 'manual', reasoning: 'Local educational test', agent_results: [] };

before(() => prepareSchema(sql => db.exec(sql)));
after(() => db.close());

async function account() {
  const id = randomUUID();
  await db.query('INSERT INTO auth.users(id) VALUES ($1)', [id]);
  await db.query('INSERT INTO public.profiles(id) VALUES ($1)', [id]);
  await db.query('INSERT INTO public.trading_settings(user_id) VALUES ($1)', [id]);
  return id;
}
const requestTimes = new Map();
async function execute(user, operation, request = decision, quote = 100, daily = 5, positions = 3) {
  if (!requestTimes.has(operation)) requestTimes.set(operation, Date.now());
  request = { created_at: requestTimes.get(operation), observed_at: requestTimes.get(operation), price_source: 'kraken_trades', ...request };
  const result = await db.query('SELECT public.midas_execute_paper_trade($1, $2, $3, $4, $5, $6) AS receipt',
    [user, operation, JSON.stringify(request), quote, daily, positions]);
  return result.rows[0].receipt;
}
async function counts(user) {
  const result = await db.query(`SELECT
    (SELECT count(*)::int FROM public.trades WHERE user_id=$1) AS trades,
    (SELECT count(*)::int FROM public.trade_audit_logs WHERE user_id=$1) AS audits,
    (SELECT count(*)::int FROM public.trade_execution_intents WHERE user_id=$1) AS intents`, [user]);
  return result.rows[0];
}

test('paper operation needs no exchange account and records an atomic audited receipt', async () => {
  const user = await account();
  const receipt = await execute(user, randomUUID());
  assert.equal(receipt.is_paper, true);
  assert.equal(receipt.state, 'paper_executed');
  assert.equal(receipt.audit_status, 'recorded');
  assert.deepEqual(await counts(user), { trades: 1, audits: 1, intents: 1 });
});
test('retry after a lost response returns exactly the original receipt even after quota exhaustion', async () => {
  const user = await account(); const operation = randomUUID();
  const original = await execute(user, operation, decision, 100, 1, 1);
  const replay = await execute(user, operation, decision, 100, 1, 1);
  assert.deepEqual(replay, original);
  assert.deepEqual(await counts(user), { trades: 1, audits: 1, intents: 1 });
});
test('a reused identifier cannot change the request or expose another account receipt', async () => {
  const user = await account(); const other = await account(); const operation = randomUUID();
  await execute(user, operation);
  await assert.rejects(execute(user, operation, decision, 200), /identifier conflict/);
  await assert.rejects(execute(other, operation), /identifier conflict/);
  assert.deepEqual(await counts(other), { trades: 0, audits: 0, intents: 0 });
});
test('an audit insert failure rolls back both the trade and execution ledger', async () => {
  const user = await account();
  await db.exec(`CREATE FUNCTION public.reject_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected audit failure'; END $$;
    CREATE TRIGGER reject_test_audit BEFORE INSERT ON public.trade_audit_logs FOR EACH ROW EXECUTE FUNCTION public.reject_test_audit();`);
  try {
    await assert.rejects(execute(user, randomUUID()), /injected audit failure/);
    assert.deepEqual(await counts(user), { trades: 0, audits: 0, intents: 0 });
  } finally { await db.exec('DROP TRIGGER reject_test_audit ON public.trade_audit_logs; DROP FUNCTION public.reject_test_audit();'); }
});
test('parallel submissions on this embedded engine preserve one receipt per operation', async () => {
  const user = await account(); const operation = randomUUID();
  const results = await Promise.all(Array.from({ length: 20 }, () => execute(user, operation)));
  assert.ok(results.every(receipt => receipt.trade_id === results[0].trade_id));
  assert.deepEqual(await counts(user), { trades: 1, audits: 1, intents: 1 });
  // PGlite serializes one connection; a multi-session PostgreSQL lock test is
  // still required before deployment. This is not that concurrency proof.
});
test('receipt insertion failure rolls back the operation, audit and account counter', async () => {
  const user = await account();
  await db.exec(`CREATE FUNCTION public.reject_test_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected receipt failure'; END $$;
    CREATE TRIGGER reject_test_receipt BEFORE INSERT ON public.trade_execution_intents FOR EACH ROW EXECUTE FUNCTION public.reject_test_receipt();`);
  try {
    await assert.rejects(execute(user, randomUUID()), /injected receipt failure/);
    assert.deepEqual(await counts(user), { trades: 0, audits: 0, intents: 0 });
    assert.equal((await db.query('SELECT daily_trades_used FROM public.profiles WHERE id=$1', [user])).rows[0].daily_trades_used, 0);
  } finally { await db.exec('DROP TRIGGER reject_test_receipt ON public.trade_execution_intents; DROP FUNCTION public.reject_test_receipt();'); }
});
test('distinct operations cannot exceed the atomic daily quota', async () => {
  const user = await account();
  const results = await Promise.allSettled([execute(user, randomUUID(), decision, 100, 1), execute(user, randomUUID(), decision, 100, 1)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.deepEqual(await counts(user), { trades: 1, audits: 1, intents: 1 });
});
test('the quote override cannot exceed risk limits and invalid prices do not persist', async () => {
  const user = await account();
  await assert.rejects(execute(user, randomUUID(), decision, 5000), /allocation limit/);
  await assert.rejects(execute(user, randomUUID(), { ...decision, entry_price: 0 }), /Invalid paper/);
  await assert.rejects(execute(user, randomUUID(), { ...decision, take_profit: 90 }), /stop or target/);
  assert.deepEqual(await counts(user), { trades: 0, audits: 0, intents: 0 });
});
test('untrusted database roles cannot call the service-only execution function', async () => {
  const user = await account();
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`);
    try { await assert.rejects(execute(user, randomUUID()), /permission denied/); }
    finally { await db.exec('RESET ROLE'); }
  }
});
test('the migration can be reapplied without losing stored receipts', async () => {
  const user = await account(); const operation = randomUUID();
  const receipt = await execute(user, operation);
  await db.exec(await migration(additive));
  await db.exec(await migration(krakenPaperSources));
  assert.deepEqual(await execute(user, operation), receipt);
});
test('recorded closing fees reduce available paper capital', async () => {
  const user = await account();
  const receipt = await execute(user, randomUUID());
  await db.query("UPDATE public.trades SET status='closed', exit_price=entry_price, pnl=0, fees=9950, created_at=now()-interval '32 days', closed_at=now()-interval '31 days' WHERE id=$1", [receipt.trade_id]);
  await assert.rejects(execute(user, randomUUID()), /Insufficient paper capital/);
});

async function observe(user, trade, price, manual = false, date = new Date().toISOString()) {
  const result = await db.query('SELECT public.midas_apply_paper_observation($1,$2,$3,$4,$5) AS receipt', [user, trade, price, date, manual]);
  return result.rows[0].receipt;
}
test('closing is atomic, includes both fees and replays without a second closing fee', async () => {
  const user = await account(); const opened = await execute(user, randomUUID());
  const close = await observe(user, opened.trade_id, 110, true);
  assert.equal(close.trade.status, 'closed'); assert.equal(close.trade.close_reason, 'manual');
  const expectedFee = opened.fees + Math.round(opened.executed_quantity * 110 * 0.001 * 1e8) / 1e8;
  assert.ok(Math.abs(Number(close.trade.fees) - expectedFee) < 1e-8);
  const replay = await observe(user, opened.trade_id, 120, true);
  assert.equal(replay.replayed, true); assert.deepEqual(replay.trade, close.trade);
  assert.deepEqual(await counts(user), { trades: 1, audits: 2, intents: 1 });
});
test('a failed close audit rolls back the close and its fees', async () => {
  const user = await account(); const opened = await execute(user, randomUUID());
  await db.exec(`CREATE FUNCTION public.reject_close_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected close failure'; END $$;
    CREATE TRIGGER reject_close_audit BEFORE INSERT ON public.trade_audit_logs FOR EACH ROW EXECUTE FUNCTION public.reject_close_audit();`);
  try {
    await assert.rejects(observe(user, opened.trade_id, 110, true), /injected close failure/);
    const row = (await db.query('SELECT status, fees FROM public.trades WHERE id=$1', [opened.trade_id])).rows[0];
    assert.equal(row.status, 'open'); assert.equal(Number(row.fees), opened.fees);
  } finally { await db.exec('DROP TRIGGER reject_close_audit ON public.trade_audit_logs; DROP FUNCTION public.reject_close_audit();'); }
});
test('a stop crossed by a price gap closes at the observed price, not a fictitious stop fill', async () => {
  const user = await account(); const opened = await execute(user, randomUUID());
  const close = await observe(user, opened.trade_id, 85);
  assert.equal(Number(close.trade.exit_price), 85); assert.equal(close.trade.close_reason, 'stop_loss');
  assert.equal(close.actions[0].action, 'close_sl');
});
test('stale, future, negative and foreign observations cannot mutate a position', async () => {
  const user = await account(); const other = await account(); const opened = await execute(user, randomUUID());
  await assert.rejects(observe(other, opened.trade_id, 100), /unavailable/);
  await assert.rejects(observe(user, opened.trade_id, -1), /Invalid/);
  await assert.rejects(observe(user, opened.trade_id, 100, true, new Date(Date.now() - 180000).toISOString()), /stale/);
  await assert.rejects(observe(user, opened.trade_id, 100, true, new Date(Date.now() + 60000).toISOString()), /stale/);
  assert.deepEqual(await counts(user), { trades: 1, audits: 1, intents: 1 });
});
test('reordered prices cannot lower a trailing stop or repeat an audited action', async () => {
  const user = await account(); const opened = await execute(user, randomUUID(), { ...decision, take_profit: 150 });
  await db.query('UPDATE public.trades SET trailing_stop_pct=2 WHERE id=$1', [opened.trade_id]);
  const time = new Date().toISOString();
  const first = await observe(user, opened.trade_id, 120, false, time);
  assert.equal(Number(first.trade.stop_loss), 117.6);
  assert.equal(first.trade.breakeven_activated, true);
  const repeat = await observe(user, opened.trade_id, 120, false, time);
  assert.equal(repeat.replayed, true); assert.deepEqual(repeat.actions, []);
  await assert.rejects(observe(user, opened.trade_id, 100, false, new Date(Date.parse(time) - 1000).toISOString()), /Out-of-order/);
  const close = await observe(user, opened.trade_id, 115, false, new Date(Date.parse(time) + 1).toISOString());
  assert.equal(close.trade.close_reason, 'trailing_stop'); assert.equal(Number(close.trade.exit_price), 115);
});
test('live positions and untrusted roles cannot use paper observation persistence', async () => {
  const user = await account(); const opened = await execute(user, randomUUID());
  await db.query('UPDATE public.trades SET is_paper_trade=false WHERE id=$1', [opened.trade_id]);
  await assert.rejects(observe(user, opened.trade_id, 100, true), /Live position mutation prohibited/);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`);
    try { await assert.rejects(observe(user, opened.trade_id, 100), /permission denied/); }
    finally { await db.exec('RESET ROLE'); }
  }
});

test('buy and sell slippage and rounded fees are calculated by the real SQL', async () => {
  for (const side of ['buy', 'sell']) {
    const user = await account();
    const receipt = await execute(user, randomUUID(), { ...decision, action: side, stop_loss: side === 'buy' ? 95 : 105, take_profit: side === 'buy' ? 110 : 90 });
    assert.equal(receipt.executed_price, side === 'buy' ? 100.05 : 99.95);
    assert.equal(receipt.executed_quantity, Math.floor(100 / receipt.executed_price * 1e8) / 1e8);
    assert.equal(receipt.fees, Math.round(receipt.executed_quantity * receipt.executed_price * 0.001 * 1e8) / 1e8);
  }
});
test('sell stop gaps and both take-profit directions use the observation, never a fictitious level fill', async () => {
  for (const [side, price, reason] of [['sell', 115, 'stop_loss'], ['buy', 120, 'take_profit'], ['sell', 80, 'take_profit']]) {
    const user = await account();
    const opened = await execute(user, randomUUID(), { ...decision, action: side, stop_loss: side === 'buy' ? 95 : 105, take_profit: side === 'buy' ? 110 : 90 });
    const closed = await observe(user, opened.trade_id, price);
    assert.equal(closed.trade.close_reason, reason); assert.equal(Number(closed.trade.exit_price), price);
    assert.equal(closed.trade.pnl_basis, 'gross');
  }
});
test('exact USDT, finite amounts and storage minimums fail atomically', async () => {
  const user = await account();
  for (const change of [{ pair: 'BTC/USD' }, { pair: 'BTC/USDC' }, { pair: 'USDT/USDT' }, { pair: 'btc/usdt' },
    { entry_price: null }, { entry_price: 'NaN' }, { entry_price: 'Infinity' }, { entry_price: 1e15 },
    { confidence: 1.1 }, { composite_score: 70 }, { risk_reward_ratio: 1 }, { stop_loss: 99.999 },
    { entry_price: 1e-10, stop_loss: 0.95e-10, take_profit: 1.1e-10 }]) {
    await assert.rejects(execute(user, randomUUID(), { ...decision, ...change }));
  }
  for (const amount of [0, -1, 'NaN', 'Infinity', 1e-10]) await assert.rejects(execute(user, randomUUID(), decision, amount));
  assert.deepEqual(await counts(user), { trades: 0, audits: 0, intents: 0 });
});
test('missing settings, stale decisions and the global halt fail closed at admission', async () => {
  const user = await account();
  await assert.rejects(execute(user, randomUUID(), { ...decision, created_at: Date.now() - 15000 }), /stale/);
  await assert.rejects(execute(user, randomUUID(), { ...decision, created_at: Date.now() + 60000 }), /stale/);
  await db.exec('UPDATE public.system_settings SET trading_halted=true WHERE id=1');
  try { await assert.rejects(execute(user, randomUUID()), /halted/); }
  finally { await db.exec('UPDATE public.system_settings SET trading_halted=false WHERE id=1'); }
  await db.query('DELETE FROM public.trading_settings WHERE user_id=$1', [user]);
  await assert.rejects(execute(user, randomUUID()), /no rows/);
  assert.deepEqual(await counts(user), { trades: 0, audits: 0, intents: 0 });
});
async function seedClosed(user, net, hoursAgo = 1, basis = 'gross') {
  return db.query(`INSERT INTO public.trades(user_id,exchange,pair,side,type,strategy,stop_loss,status,entry_price,exit_price,quantity,quote_amount,
    fees,pnl,pnl_basis,created_at,closed_at,is_paper_trade)
    VALUES($1,'paper','BTC/USDT','buy','market','manual',95,'closed',100,100,1,100,1,$2,$3,now()-($4::numeric+1)*interval '1 hour',now()-$4::numeric*interval '1 hour',true)`,
    [user, basis === 'gross' ? net + 1 : net, basis, hoursAgo]);
}
test('gross and net historical representations consume the same realized loss budgets once', async () => {
  for (const basis of ['gross', 'net']) {
    for (const [loss, age] of [[100, 1], [500, 48], [2000, 240]]) {
      const user = await account(); await seedClosed(user, -loss, age, basis);
      await assert.rejects(execute(user, randomUUID()), /loss budget/);
    }
  }
});
test('three recent net losses activate cooldown; expiry permits a new operation', async () => {
  const user = await account();
  for (const age of [0.1, 0.2, 0.3]) await seedClosed(user, -1, age);
  await assert.rejects(execute(user, randomUUID()), /cooldown/);
  await db.query("UPDATE public.trades SET closed_at=closed_at-interval '1 hour',created_at=created_at-interval '1 hour' WHERE user_id=$1", [user]);
  assert.equal((await execute(user, randomUUID())).success, true);
});
test('unknown PNL provenance and incoherent history block a new admission', async () => {
  for (const alteration of ["pnl_basis=NULL", "fees=-1", "closed_at=created_at-interval '1 second'", "pnl='NaN'::numeric", "exit_price=NULL", "quantity=0"]) {
    const user = await account(); await seedClosed(user, 1);
    await db.query(`UPDATE public.trades SET ${alteration} WHERE user_id=$1`, [user]);
    await assert.rejects(execute(user, randomUUID()), /history contains invalid/);
  }
});
test('pair exposure, total exposure and plan caps are checked inside the transaction', async () => {
  for (const [rows, pair, error] of [
    [[['BTC/USDT', 1950]], 'BTC/USDT', /pair exposure/],
    [[['ETH/USDT', 1950], ['SOL/USDT', 2000], ['BNB/USDT', 2000]], 'BTC/USDT', /total exposure/],
  ]) {
    const user = await account(); await db.query("UPDATE public.profiles SET plan='ultra' WHERE id=$1", [user]);
    await db.query('UPDATE public.trading_settings SET max_concurrent_positions=5 WHERE user_id=$1', [user]);
    for (const [symbol, quote] of rows) await db.query(`INSERT INTO public.trades(user_id,exchange,pair,side,type,strategy,stop_loss,status,entry_price,quantity,quote_amount,fees,is_paper_trade)
      VALUES($1,'paper',$2,'buy','market','manual',95,'open',100,$3/100,$3,0,true)`, [user, symbol, quote]);
    await assert.rejects(execute(user, randomUUID(), { ...decision, pair }, 100, 999999, 999999), error);
  }
  const user = await account(); await db.query('UPDATE public.profiles SET daily_trades_used=5,daily_trades_reset_at=now()+interval \'1 day\' WHERE id=$1', [user]);
  await assert.rejects(execute(user, randomUUID(), decision, 100, 999999, 999999), /daily limit/);
});
test('ordinary observations are audited and roll back their price on audit failure', async () => {
  const user = await account(); const opened = await execute(user, randomUUID());
  await db.exec(`CREATE FUNCTION public.reject_observation_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected observation failure'; END $$;
    CREATE TRIGGER reject_observation_audit BEFORE INSERT ON public.trade_audit_logs FOR EACH ROW EXECUTE FUNCTION public.reject_observation_audit();`);
  try {
    await assert.rejects(observe(user, opened.trade_id, 101), /injected observation failure/);
    const row = (await db.query('SELECT price_observed_at FROM public.trades WHERE id=$1', [opened.trade_id])).rows[0];
    assert.equal(row.price_observed_at, null);
  } finally { await db.exec('DROP TRIGGER reject_observation_audit ON public.trade_audit_logs; DROP FUNCTION public.reject_observation_audit();'); }
  const result = await observe(user, opened.trade_id, 101); assert.deepEqual(result.actions, []);
  assert.deepEqual(await counts(user), { trades: 1, audits: 2, intents: 1 });
});
test('same-time conflicting observations and inconsistent closed history never return success', async () => {
  const user = await account(); const opened = await execute(user, randomUUID()); const date = new Date().toISOString();
  await observe(user, opened.trade_id, 101, false, date);
  await assert.rejects(observe(user, opened.trade_id, 102, false, date), /Conflicting/);
  await observe(user, opened.trade_id, 101, true, date);
  await db.query('UPDATE public.trades SET pnl_basis=NULL WHERE id=$1', [opened.trade_id]);
  await assert.rejects(observe(user, opened.trade_id, 110, true), /inconsistent/);
});
test('the service-only legacy admission function is revoked after all three migrations', async () => {
  await db.exec('SET ROLE service_role');
  try { await assert.rejects(db.query('SELECT public.execute_paper_trade_atomic($1::jsonb)', ['{}']), /permission denied/); }
  finally { await db.exec('RESET ROLE'); }
});
test('real RLS policies isolate accounts and block direct writes, role and quota escalation', async () => {
  const user = await account(); const other = await account(); await execute(user, randomUUID()); await execute(other, randomUUID());
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec('SET ROLE authenticated');
  try {
    for (const table of ['trades','trade_audit_logs','trade_execution_intents','trading_settings']) {
      const rows = (await db.query(`SELECT user_id FROM public.${table}`)).rows;
      assert.equal(rows.length, 1, table); assert.equal(rows[0].user_id, user);
      const changed = await db.query(`UPDATE public.${table} SET user_id=$1 RETURNING user_id`, [other]);
      assert.equal(changed.rows.length, 0, table);
    }
    await assert.rejects(db.query("UPDATE public.profiles SET role='super_admin' WHERE id=$1", [user]), /role|privilege|service-owned/i);
    await assert.rejects(db.query("UPDATE public.profiles SET plan='ultra',daily_trades_used=0 WHERE id=$1", [user]), /quota|plan|server/i);
    await assert.rejects(db.query(`INSERT INTO public.trades(user_id,exchange,pair,side,type,strategy,stop_loss,entry_price,quantity,quote_amount) VALUES($1,'paper','BTC/USDT','buy','market','manual',95,100,1,100)`, [user]), /row-level security/);
  } finally { await db.exec('RESET ROLE'); }
  await db.query("SELECT set_config('request.jwt.claim.sub','',false)"); await db.exec('SET ROLE anon');
  try { assert.equal((await db.query('SELECT id FROM public.trades')).rows.length, 0); }
  finally { await db.exec('RESET ROLE'); }
});
