// The SQL suite checks buy/sell slippage and atomic trade/audit/receipt writes.
// This suite checks the actual service wrapper rather than duplicating SQL math.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoordinatorDecision } from '@/lib/agents/types';
const operationId = 'abcdefab-cdef-4abc-8def-abcdefabcdef';
const decision: CoordinatorDecision = { action: 'buy', pair: 'BTC/USDT', entry_price: 100,
  stop_loss: 95, take_profit: 110, position_size_pct: 1, confidence: 0.8, composite_score: 0.7,
  risk_reward_ratio: 2, strategy: 'manual', reasoning: 'test', agent_results: [], approved_by_shield: false, created_at: Date.now() };

for (const [label, change] of [ ['hold', { action: 'hold' }], ['zero', { entry_price: 0 }], ['negative', { entry_price: -1 }] ] as const) {
  test(`executePaperTrade rejects ${label} before persistence`, async t => {
    t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => { throw new Error('must not read'); } } });
    const { executePaperTrade } = await import(`./paper-trading-engine.ts?case=${label}`);
    const result = await executePaperTrade({ ...decision, ...change }, 'user-123', { operationId });
    assert.equal(result.success, false); assert.equal(result.state, 'not_executed'); assert.equal(result.executed_quantity, 0);
  });
}
for (const side of ['buy', 'sell'] as const) {
  test(`executePaperTrade forwards ${side} intent and preserves the atomic receipt`, async t => {
    const receipt = { success: true, trade_id: '22222222-2222-4222-8222-222222222222', order_id: `PAPER-${operationId}`, operation_id: operationId,
      executed_price: side === 'buy' ? 100.05 : 99.95, executed_quantity: 0.99950024, fees: 0.1,
      slippage_pct: 0.05, is_paper: true, error: null, timestamp: Date.now(), state: 'paper_executed', audit_status: 'recorded' };
    const request = { ...decision, action: side, stop_loss: side === 'buy' ? 95 : 105, take_profit: side === 'buy' ? 110 : 90 };
    let calls = 0;
    t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ rpc: async (name: string, args: Record<string, unknown>) => {
      calls++; assert.equal(name, 'midas_execute_paper_trade'); assert.equal(args.p_operation_id, operationId);
      assert.deepEqual(args.p_decision, request); assert.equal(args.p_quote_amount, 100);
      return { data: receipt, error: null };
    } }) } });
    const { executePaperTrade } = await import(`./paper-trading-engine.ts?case=${side}`);
    assert.deepEqual(await executePaperTrade(request, 'user-123', { operationId, quoteAmount: 100 }), receipt);
    assert.equal(calls, 1);
  });
}
test('a database or transport failure reports an unknown outcome without a fictitious fill', async t => {
  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ rpc: async () => ({ data: null, error: { message: 'private database detail' } }) }) } });
  const { executePaperTrade } = await import(`./paper-trading-engine.ts?${'case=database-error'}`);
  const result = await executePaperTrade(decision, 'user-123', { operationId });
  assert.equal(result.state, 'reconciliation_required'); assert.equal(result.audit_status, 'unknown');
  assert.equal(result.operation_id, operationId); assert.equal(result.trade_id, null); assert.equal(result.executed_quantity, 0);
  assert.equal(result.error?.includes('private database'), false);
});
