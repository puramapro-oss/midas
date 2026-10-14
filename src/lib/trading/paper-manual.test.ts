import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
const operation = 'abcdefab-cdef-4abc-8def-abcdefabcdef';
const input = { operation_id: operation, pair: 'BTC/USDT', side: 'buy' as const, quoteAmount: 100, stopLossPct: 1, takeProfitPct: 2 };
const receipt = { success: true, trade_id: '00000000-0000-4000-8000-000000000001', operation_id: operation,
  order_id: `PAPER-${operation}`, executed_price: 100, executed_quantity: 1, fees: 0.1, slippage_pct: 0.05,
  is_paper: true, error: null, timestamp: Date.now(), state: 'paper_executed', audit_status: 'recorded' };
function setup(t: TestContext, data: unknown = null, quote: unknown = { pair: 'BTC/USDT', price: 100, observed_at: Date.now(), source: 'binance_aggTrades' }) {
  let reads = 0; const decisions: Array<Record<string, unknown>> = [];
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data, error: null }) };
  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ from: () => q }) } });
  t.mock.module('@/lib/exchange/binance-public', { namedExports: { fetchPaperQuote: async () => { reads++; return quote; } } });
  t.mock.module('./trade-executor', { namedExports: { executeTrade: async (decision: Record<string, unknown>, user: string, options: Record<string, unknown>) => {
    assert.equal(user, 'account-a'); assert.equal(options.operationId, operation); decisions.push(decision); return receipt;
  } } });
  return { decisions, reads: () => reads };
}
const saved = (status = 'confirmed') => ({ execution_mode: 'paper', status, exchange_response: receipt,
  request_payload: { decision: { manual_intent: { pair: input.pair, side: input.side, quoteAmount: input.quoteAmount,
    stopLossPct: input.stopLossPct, takeProfitPct: input.takeProfitPct } } } });
let variant = 0;
const load = () => import(`./paper-manual.ts?variant=${variant++}`);

test('a confirmed operation replays before reading a new quote or rerunning risk', async t => {
  const env = setup(t, saved(), null); const { executeManualPaperTrade } = await load();
  const result = await executeManualPaperTrade(input, 'account-a');
  assert.equal(result.success, true); assert.equal(result.replayed, true); assert.equal(result.trade_id, receipt.trade_id);
  assert.equal(env.reads(), 0); assert.equal(env.decisions.length, 0);
});
test('changed intent and pending operation cannot produce another trade', async t => {
  const env = setup(t, saved('pending')); const { executeManualPaperTrade } = await load();
  assert.equal((await executeManualPaperTrade(input, 'account-a')).state, 'reconciliation_required');
  assert.equal((await executeManualPaperTrade({ ...input, quoteAmount: 101 }, 'account-a')).state, 'not_executed');
  assert.equal(env.reads(), 0); assert.equal(env.decisions.length, 0);
});
test('a new operation preserves exact intent, observed timestamp and operation UUID', async t => {
  const quote = { pair: 'BTC/USDT', price: 100, observed_at: Date.now(), source: 'binance_aggTrades' };
  const env = setup(t, null, quote); const { executeManualPaperTrade } = await load();
  const result = await executeManualPaperTrade(input, 'account-a');
  assert.equal(result.state, 'paper_executed'); assert.equal(env.decisions[0].entry_price, 100);
  assert.equal(env.decisions[0].observed_at, quote.observed_at); assert.equal(env.decisions[0].price_source, quote.source);
  assert.deepEqual(env.decisions[0].manual_intent, saved().request_payload.decision.manual_intent);
});
for (const [name, quote] of Object.entries({ missing: null,
  stale: { pair: 'BTC/USDT', price: 100, observed_at: Date.now() - 180000, source: 'binance_aggTrades' },
  foreign: { pair: 'ETH/USDT', price: 100, observed_at: Date.now(), source: 'binance_aggTrades' } })) {
  test(`${name} quote cannot create a paper trade`, async t => {
    const env = setup(t, null, quote); const { executeManualPaperTrade } = await load();
    assert.equal((await executeManualPaperTrade(input, 'account-a')).state, 'not_executed'); assert.equal(env.decisions.length, 0);
  });
}
test('missing UUID or explicit stop/target and invalid quote amounts fail before market access', async t => {
  const env = setup(t); const { executeManualPaperTrade } = await load();
  for (const patch of [{ operation_id: '' }, { stopLossPct: undefined }, { takeProfitPct: NaN }, { quoteAmount: -1 }, { pair: 'BTC/USD' }]) {
    assert.equal((await executeManualPaperTrade({ ...input, ...patch }, 'account-a')).state, 'not_executed');
  }
  assert.equal(env.reads(), 0);
});
