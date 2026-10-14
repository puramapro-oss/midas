// Existing seven scenarios retained with retrospective-only expectations.
// Synthetic DB; never a remote database or a provider.
import test from 'node:test';
import assert from 'node:assert/strict';
const scope = { userId: 'account-a', isPaper: true };
const scenarios = [
  { name: 'DB failure', pnl: [], error: true },
  { name: 'empty history', pnl: [] },
  { name: 'high winrate is not a bullish permission', pnl: [100, 50, 80, 120, -30, 90] },
  { name: 'low winrate is not a bearish permission', pnl: [-50, -30, 20, -80, -40, 15] },
  { name: 'null and undefined PnL are never converted to zero', pnl: [null, undefined, 50] },
  { name: 'small sample is not predictive confidence', pnl: [30, 20, -10] },
  { name: 'query throws', pnl: [], throws: true },
];
for (const [index, scenario] of scenarios.entries()) {
  test(`memory-agent: ${scenario.name}`, async t => {
    let busCalls = 0;
    t.mock.module('./agent-bus', { namedExports: { publishSignal: async () => { busCalls++; }, publishHeartbeat: async () => { busCalls++; } } });
    const timestamp = new Date().toISOString();
    const rows = scenario.pnl.map((pnl, i) => ({ id: String(i), user_id: scope.userId, is_paper_trade: true, pair: 'BTC/USDT', strategy: 'trend', status: 'closed',
      side: 'buy', quantity: 1, quote_amount: 100, entry_price: 100, exit_price: 110, stop_loss: null, take_profit: null, exchange: 'paper',
      created_at: timestamp, updated_at: timestamp, closed_at: timestamp, pnl, fees: 0, pnl_basis: 'net' }));
    const query = { select: () => query, eq: () => query, gte: () => query, lte: () => query, order: () => query,
      limit: async () => { if (scenario.throws) throw new Error('PRIVATE_DB'); return { data: rows, count: rows.length, error: scenario.error ? { message: 'PRIVATE_DB' } : null }; } };
    t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ from: () => query }) } });
    const { analyzeMemory } = await import(`./memory-agent.ts?case=${index}`);
    const result = await analyzeMemory('BTC/USDT', scope);
    assert.equal(result.signal, 'neutral'); assert.equal(result.score, 0); assert.equal(result.confidence, 0);
    const invalid = scenario.error || scenario.throws || scenario.pnl.some(pnl => pnl === null || pnl === undefined);
    assert.equal(result.data.availability, invalid ? 'unavailable' : 'available');
    assert.equal(result.data.trades_analyzed, invalid ? null : rows.length);
    if (!invalid) assert.equal((result.data.summary as { totalPnl: number }).totalPnl, scenario.pnl.reduce<number>((sum, pnl) => sum + (pnl ?? 0), 0));
    assert.ok(!result.reasoning.includes('PRIVATE_DB')); assert.equal(busCalls, 0);
    assert.equal(result.data.total_pnl, undefined);
  });
}
