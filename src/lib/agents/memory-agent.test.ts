// =============================================================================
// MIDAS — Memory Agent Tests
// Tests DB query failures, empty results, winrate calculation
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

test('memory-agent: DB query fails returns neutral + low confidence + error message', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: {
      createServiceClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  limit: async () => ({ data: null, error: { message: 'Database connection failed' } }),
                }),
              }),
            }),
          }),
        }),
      }),
    },
  });

  const { analyzeMemory } = await import(`./memory-agent.ts?case=${1}`);
  const result = await analyzeMemory('BTC/USDT');

  assert.equal(result.signal, 'neutral', 'should be neutral on DB error');
  assert.ok(result.confidence <= 0.5, `confidence should be low, got ${result.confidence}`);
  assert.ok(
    result.reasoning.includes('indisponible') || result.reasoning.includes('Database'),
    `reasoning should mention error: ${result.reasoning}`
  );
  assert.equal(result.data.trades_analyzed, 0);
});

test('memory-agent: no historical trades returns neutral + clear message', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: {
      createServiceClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
        }),
      }),
    },
  });

  const { analyzeMemory } = await import(`./memory-agent.ts?case=${2}`);
  const result = await analyzeMemory('ETH/USDT');

  assert.equal(result.signal, 'neutral');
  assert.equal(result.confidence, 0.4, 'confidence should be default 0.4');
  assert.ok(result.reasoning.includes('Aucun trade') || result.reasoning.includes('pas de pattern'));
  assert.equal(result.data.trades_analyzed, 0);
});

test('memory-agent: high winrate (>60%) returns bullish signal', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: {
      createServiceClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  limit: async () => ({
                    data: [
                      { id: '1', pair: 'BTC/USDT', strategy: 'trend', pnl: 100, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '2', pair: 'BTC/USDT', strategy: 'trend', pnl: 50, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '3', pair: 'BTC/USDT', strategy: 'trend', pnl: 80, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '4', pair: 'BTC/USDT', strategy: 'trend', pnl: 120, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '5', pair: 'BTC/USDT', strategy: 'trend', pnl: -30, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '6', pair: 'BTC/USDT', strategy: 'trend', pnl: 90, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    },
  });

  const { analyzeMemory } = await import(`./memory-agent.ts?case=${3}`);
  const result = await analyzeMemory('BTC/USDT');

  assert.equal(result.signal, 'bullish', 'high winrate should produce bullish signal');
  assert.equal(result.confidence, 0.65, 'confidence should be 0.65 for favorable history');
  assert.ok(result.reasoning.includes('favorable') || result.reasoning.includes('bullish'));
  assert.equal(result.data.trades_analyzed, 6);
});

test('memory-agent: low winrate (<40%) returns bearish signal', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: {
      createServiceClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  limit: async () => ({
                    data: [
                      { id: '1', pair: 'SOL/USDT', strategy: 'scalp', pnl: -50, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '2', pair: 'SOL/USDT', strategy: 'scalp', pnl: -30, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '3', pair: 'SOL/USDT', strategy: 'scalp', pnl: 20, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '4', pair: 'SOL/USDT', strategy: 'scalp', pnl: -80, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '5', pair: 'SOL/USDT', strategy: 'scalp', pnl: -40, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '6', pair: 'SOL/USDT', strategy: 'scalp', pnl: 15, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    },
  });

  const { analyzeMemory } = await import(`./memory-agent.ts?case=${4}`);
  const result = await analyzeMemory('SOL/USDT');

  assert.equal(result.signal, 'bearish', 'low winrate should produce bearish signal');
  assert.equal(result.confidence, 0.65, 'confidence should be 0.65 for unfavorable history');
  assert.ok(result.reasoning.includes('défavorable') || result.reasoning.includes('prudence'));
});

test('memory-agent: malformed trade data (null PnL) does not crash', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: {
      createServiceClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  limit: async () => ({
                    data: [
                      { id: '1', pair: 'ETH/USDT', strategy: null, pnl: null, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '2', pair: 'ETH/USDT', strategy: 'trend', pnl: undefined, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '3', pair: 'ETH/USDT', strategy: 'trend', pnl: 50, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    },
  });

  const { analyzeMemory } = await import(`./memory-agent.ts?case=${5}`);
  const result = await analyzeMemory('ETH/USDT');

  // Should treat null/undefined PnL as 0
  assert.equal(result.agent_name, 'memory');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  assert.ok(!isNaN(result.score) && isFinite(result.score));
});

test('memory-agent: few trades (<5) returns neutral with medium confidence', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: {
      createServiceClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  limit: async () => ({
                    data: [
                      { id: '1', pair: 'BTC/USDT', strategy: 'trend', pnl: 30, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '2', pair: 'BTC/USDT', strategy: 'trend', pnl: 20, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                      { id: '3', pair: 'BTC/USDT', strategy: 'trend', pnl: -10, status: 'closed', created_at: new Date().toISOString(), is_paper_trade: true },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    },
  });

  const { analyzeMemory } = await import(`./memory-agent.ts?case=${6}`);
  const result = await analyzeMemory('BTC/USDT');

  // With only 3 trades, winrate is 66% but total < 5, so should not trigger strong signal
  assert.equal(result.signal, 'neutral', 'few trades should not produce strong signal');
  assert.equal(result.confidence, 0.5, 'confidence should be 0.5 for small sample');
});

test('memory-agent: exception during query handled gracefully', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: {
      createServiceClient: () => ({
        from: () => ({
          select: () => {
            throw new Error('Unexpected DB exception');
          },
        }),
      }),
    },
  });

  const { analyzeMemory } = await import(`./memory-agent.ts?case=${7}`);
  const result = await analyzeMemory('BTC/USDT');

  assert.equal(result.signal, 'neutral');
  assert.ok(result.reasoning.includes('indisponible') || result.reasoning.includes('Unexpected'));
  assert.equal(result.data.trades_analyzed, 0);
});
