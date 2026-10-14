// Transport boundary tests. Actual close/fee/locking rules run in tests/paper SQL.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';

function setup(t: TestContext, rows: Array<Record<string, unknown>>, options: { count?: number; failId?: string; replay?: boolean } = {}) {
  const calls: unknown[][] = []; let reads = 0;
  const q = { select: () => q, eq: () => q, abortSignal: () => q,
    limit: async () => ({ data: rows, error: null, count: options.count ?? rows.length }) };
  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ from: () => q }) } });
  t.mock.module('@/lib/exchange/binance-public', { namedExports: { fetchPaperQuote: async () => {
    reads++; return { pair: 'BTC/USDT', price: 89, observed_at: Date.now(), source: 'binance_aggTrades' };
  } } });
  t.mock.module('./paper-position', { namedExports: { applyPaperObservation: async (...args: unknown[]) => {
    calls.push(args); if (args[1] === options.failId) throw new Error('Unconfirmed paper observation');
    return { trade: {}, replayed: !!options.replay, actions: options.replay ? [] : [{ position_id: args[1], action: 'close_sl', close_price: 89 }] };
  } } });
  return { calls, reads: () => reads };
}
const position = (id = 'one') => ({ id, user_id: 'account-a', pair: 'BTC/USDT', is_paper_trade: true, current_price: 999999 });
let variant = 0;
const load = () => import(`./trade-monitor.ts?case=${variant++}`);

test('fresh observed price and owner are passed to the atomic RPC wrapper', async t => {
  const env = setup(t, [position()]); const { monitorPositions } = await load();
  const result = await monitorPositions('account-a');
  assert.equal(result.actions_taken[0].close_price, 89);
  assert.deepEqual(env.calls[0].slice(0, 2), ['account-a', 'one']);
  assert.equal(env.calls[0][4], 'BTC/USDT'); assert.equal(env.reads(), 1);
});
test('two positions on one market share one observed quote', async t => {
  const env = setup(t, [position(), position('two')]); const { monitorPositions } = await load();
  const result = await monitorPositions('account-a');
  assert.equal(result.positions_checked, 2); assert.equal(env.reads(), 1); assert.equal(env.calls.length, 2);
});
test('live rows cannot reach paper persistence', async t => {
  const env = setup(t, [{ ...position(), is_paper_trade: false }]); const { monitorPositions } = await load();
  const result = await monitorPositions('account-a');
  assert.equal(result.errors.length, 1); assert.equal(env.calls.length, 0);
});
test('a cross-account row fails the inventory before fetching quotes', async t => {
  const env = setup(t, [{ ...position(), user_id: 'other' }]); const { monitorPositions } = await load();
  const result = await monitorPositions('account-a');
  assert.equal(result.positions_checked, 0); assert.equal(result.errors.length, 1); assert.equal(env.reads(), 0);
});
test('a truncated inventory cannot be reported as completely checked', async t => {
  const env = setup(t, [position()], { count: 2 }); const { monitorPositions } = await load();
  const result = await monitorPositions('account-a');
  assert.equal(result.positions_checked, 0); assert.equal(result.errors.length, 1); assert.equal(env.reads(), 0);
});
test('unconfirmed persistence for one position does not stop its neighbour', async t => {
  setup(t, [position(), position('two')], { failId: 'one' }); const { monitorPositions } = await load();
  const result = await monitorPositions('account-a');
  assert.equal(result.errors.length, 1); assert.equal(result.actions_taken.length, 1);
  assert.equal(result.actions_taken[0].position_id, 'two');
});
test('reconciled closes add no new action and missing account is rejected', async t => {
  setup(t, [position()], { replay: true }); const { monitorPositions } = await load();
  assert.equal((await monitorPositions('account-a')).actions_taken.length, 0);
  await assert.rejects(monitorPositions(''), /requires an account/);
});
