import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoordinatorDecision } from '@/lib/agents/types';
const operationId = 'abcdefab-cdef-4abc-8def-abcdefabcdef';
const decision: CoordinatorDecision = { action: 'buy', pair: 'BTC/USDT', entry_price: 100, stop_loss: 95,
  take_profit: 110, position_size_pct: 1, confidence: 0.8, composite_score: 0.7, risk_reward_ratio: 2,
  strategy: 'manual', reasoning: 'test', agent_results: [], approved_by_shield: false, created_at: Date.now() };
for (const [name, change, quoteAmount] of [
  ['NaN price', { entry_price: NaN }, 100], ['infinite amount', {}, Infinity],
  ['negative amount', {}, -100], ['oversized percentage', { position_size_pct: 150 }, 100],
] as const) {
  test(`executePaperTrade rejects ${name} without persistence`, async t => {
    t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => { throw new Error('must not read'); } } });
    const { executePaperTrade } = await import(`./paper-trading-engine.ts?edge=${name}`);
    const result = await executePaperTrade({ ...decision, ...change }, 'user-123', { operationId, quoteAmount });
    assert.equal(result.success, false); assert.equal(result.state, 'not_executed'); assert.equal(result.audit_status, 'not_recorded');
  });
}
test('malformed receipt fees are unknown rather than an apparent successful fill', async t => {
  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ rpc: async () => ({ data: {
    success: true, trade_id: 'trade-1', order_id: `PAPER-${operationId}`, operation_id: operationId,
    executed_price: 100, executed_quantity: 1, fees: -1, slippage_pct: 0.05, is_paper: true,
    error: null, timestamp: Date.now(), state: 'paper_executed', audit_status: 'recorded',
  }, error: null }) }) } });
  const { executePaperTrade, PAPER_FEE_RATE } = await import(`./paper-trading-engine.ts?${'edge=receipt'}`);
  assert.equal(PAPER_FEE_RATE, 0.001); // Actual rounded fees are tested against SQL.
  const result = await executePaperTrade(decision, 'user-123', { operationId });
  assert.equal(result.success, false); assert.equal(result.state, 'reconciliation_required');
});
