import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';

const id = 'abcdefab-cdef-4abc-8def-abcdefabcdef';
const closed = { id, user_id: 'account-a', pair: 'BTC/USDT', status: 'closed', is_paper_trade: true,
  entry_price: 100, exit_price: 110, quantity: 1, quote_amount: 100, fees: 0.21,
  pnl: 10, pnl_basis: 'gross', closed_at: new Date().toISOString() };
let variant = 0;
const load = () => import(`./paper-position.ts?variant=${variant++}`);
function setup(t: TestContext, status = 'closed', receipt: unknown = { trade: closed, replayed: true, actions: [] }, failure = false) {
  let quotes = 0; const writes: Array<Record<string, unknown>> = [];
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { ...closed, status }, error: null }) };
  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ from: () => q,
    rpc: (name: string, args: Record<string, unknown>) => ({ abortSignal: async () => {
      assert.equal(name, 'midas_apply_paper_observation'); writes.push(args);
      if (failure) throw new Error('response lost');
      return { data: receipt, error: null };
    } }),
  }) } });
  t.mock.module('@/lib/exchange/binance-public', { namedExports: { fetchPaperQuote: async () => {
    quotes++; return { pair: 'BTC/USDT', price: 110, observed_at: Date.now(), source: 'binance_aggTrades' };
  } } });
  return { writes, quotes: () => quotes };
}
test('a previously closed position reconciles by stable trade ID without a new quote', async t => {
  const env = setup(t); const { closePaperPosition } = await load();
  assert.deepEqual(await closePaperPosition('account-a', id), { trade: closed, replayed: true, actions: [] });
  assert.equal(env.quotes(), 0);
  assert.deepEqual(env.writes, [{ p_user_id: 'account-a', p_trade_id: id, p_price: 0, p_observed_at: null, p_manual_close: true }]);
});
test('an open position closes through the same atomic RPC with original quote evidence', async t => {
  const env = setup(t, 'open', { trade: closed, replayed: false, actions: [] }); const { closePaperPosition } = await load();
  assert.equal((await closePaperPosition('account-a', id)).trade.status, 'closed');
  assert.equal(env.quotes(), 1); assert.equal(env.writes.length, 1);
  assert.equal(env.writes[0].p_trade_id, id); assert.equal(env.writes[0].p_price, 110);
  assert.equal(env.writes[0].p_manual_close, true); assert.ok(Date.parse(String(env.writes[0].p_observed_at)));
});
test('a lost close response never becomes a confirmed successful result', async t => {
  const env = setup(t, 'open', undefined, true); const { closePaperPosition } = await load();
  await assert.rejects(closePaperPosition('account-a', id), /response lost/);
  assert.equal(env.writes.length, 1); assert.equal(env.writes[0].p_trade_id, id);
});
for (const [name, patch] of Object.entries({ foreign: { user_id: 'account-b' }, invalidMoney: { fees: NaN },
  unknownPnl: { pnl_basis: null }, missingExit: { exit_price: null } })) {
  test(`closed reconciliation refuses ${name} receipt`, async t => {
    const env = setup(t, 'closed', { trade: { ...closed, ...patch }, replayed: true, actions: [] });
    const { closePaperPosition } = await load();
    await assert.rejects(closePaperPosition('account-a', id), /unconfirmed/); assert.equal(env.quotes(), 0);
  });
}
