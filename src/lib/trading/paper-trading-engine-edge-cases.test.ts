// =============================================================================
// MIDAS — Paper Trading Engine Tests (Edge Cases)
// Validates fee calculation, NaN/Infinity rejection, and malformed input
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoordinatorDecision } from '@/lib/agents/types';

// Narrow type for fake Supabase client used in these tests
interface FakeSupabaseInsertChain {
  select: () => {
    single: () => Promise<{ data: { id: string } | null; error: { message: string } | null }>;
  };
}

interface FakeSupabaseClient {
  from: (table: string) => {
    select: () => {
      eq: () => {
        single: () => Promise<{ data: { paper_capital: number } | null; error: null }>;
      };
    };
    insert: (data: Record<string, unknown>) => FakeSupabaseInsertChain;
  };
  rpc?: (fn: string, args: Record<string, unknown>) => {
    single: () => Promise<{ data: { id: string } | null; error: { message: string; code?: string } | null }>;
  };
}

test('executePaperTrade: fee calculation is correct', async (t) => {
  const fakeClient: FakeSupabaseClient = {
    from: (_table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { paper_capital: 10000 }, error: null }),
        }),
      }),
      insert: (_data: Record<string, unknown>) => {
        return {
          select: () => ({
            single: async () => ({ data: { id: 'trade-3' }, error: null }),
          }),
        };
      },
    }),
    rpc: (_fn: string, _args: Record<string, unknown>) => ({
      single: async () => ({ data: { id: 'trade-3' }, error: null }),
    }),
  };

  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => fakeClient },
  });

  const mod = await import(`./paper-trading-engine?case=${1}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test',
    composite_score: 70,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.executePaperTrade(decision, 'user-123');

  assert.equal(result.success, true);
  // Fee = quantity * executedPrice * PAPER_FEE_RATE (0.001)
  const expectedFee = result.executed_quantity * result.executed_price * mod.PAPER_FEE_RATE;
  assert.equal(result.fees, expectedFee);
  assert.ok(result.fees > 0);
});

test('executePaperTrade: NaN entry_price is rejected', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => ({}) },
  });

  const mod = await import(`./paper-trading-engine?case=${2}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: NaN,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test',
    composite_score: 70,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.executePaperTrade(decision, 'user-123');

  assert.equal(result.success, false);
  assert.ok(result.error?.includes('Invalid entry price'));
});

test('executePaperTrade: Infinity requestedQuoteAmount is rejected', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => ({}) },
  });

  const mod = await import(`./paper-trading-engine?case=${3}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test',
    composite_score: 70,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.executePaperTrade(decision, 'user-123', Infinity);

  assert.equal(result.success, false);
  assert.ok(result.error?.includes('Invalid requested quote amount'));
});

test('executePaperTrade: negative requestedQuoteAmount is rejected', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => ({}) },
  });

  const mod = await import(`./paper-trading-engine?case=${4}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test',
    composite_score: 70,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.executePaperTrade(decision, 'user-123', -100);

  assert.equal(result.success, false);
  assert.ok(result.error?.includes('Invalid requested quote amount'));
});

test('executePaperTrade: position_size_pct > 100 is rejected', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => ({}) },
  });

  const mod = await import(`./paper-trading-engine?case=${5}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 150,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test',
    composite_score: 70,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.executePaperTrade(decision, 'user-123');

  assert.equal(result.success, false);
  assert.ok(result.error?.includes('Invalid position size'));
});
