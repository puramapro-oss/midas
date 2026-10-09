// =============================================================================
// MIDAS — Paper Trading Engine Tests (Basic Validation)
// Validates slippage, price validation, and DB error handling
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
    select?: () => {
      eq: () => {
        single: () => Promise<{ data: { paper_capital: number } | null; error: null }>;
      };
    };
    insert?: (data: Record<string, unknown>) => FakeSupabaseInsertChain;
  };
  rpc?: (fn: string, args: Record<string, unknown>) => {
    single: () => Promise<{ data: { id: string } | null; error: { message: string; code?: string } | null }>;
  };
}

test('executePaperTrade: hold action is rejected', async (t) => {
  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => ({}) },
  });

  const mod = await import(`./paper-trading-engine?case=${1}`);
  const decision: CoordinatorDecision = {
    action: 'hold',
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

  assert.equal(result.success, false);
  assert.equal(result.error, 'Cannot execute paper trade for hold action');
  assert.equal(result.trade_id, null);
  assert.equal(result.executed_quantity, 0);
});

test('executePaperTrade: buy slippage increases executed price', async (t) => {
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
            single: async () => ({ data: { id: 'trade-1' }, error: null }),
          }),
        };
      },
    }),
    rpc: (_fn: string, _args: Record<string, unknown>) => ({
      single: async () => ({ data: { id: 'trade-1' }, error: null }),
    }),
  };

  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => fakeClient },
  });

  const mod = await import(`./paper-trading-engine?case=${2}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test buy',
    composite_score: 70,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.executePaperTrade(decision, 'user-123');

  assert.equal(result.success, true);
  // Buy slippage should INCREASE price (slippageDirection = 1)
  assert.ok(result.executed_price > decision.entry_price, `Expected executed price > entry price for buy, got ${result.executed_price} vs ${decision.entry_price}`);
  assert.ok(result.slippage_pct >= 0.01 && result.slippage_pct <= 0.15);
});

test('executePaperTrade: sell slippage decreases executed price', async (t) => {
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
            single: async () => ({ data: { id: 'trade-2' }, error: null }),
          }),
        };
      },
    }),
    rpc: (_fn: string, _args: Record<string, unknown>) => ({
      single: async () => ({ data: { id: 'trade-2' }, error: null }),
    }),
  };

  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => fakeClient },
  });

  const mod = await import(`./paper-trading-engine?case=${3}`);
  const decision: CoordinatorDecision = {
    action: 'sell',
    pair: 'BTC/USDT',
    entry_price: 50000,
    stop_loss: 51000,
    take_profit: 48000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test sell',
    composite_score: 70,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.executePaperTrade(decision, 'user-123');

  assert.equal(result.success, true);
  // Sell slippage should DECREASE price (slippageDirection = -1)
  assert.ok(result.executed_price < decision.entry_price, `Expected executed price < entry price for sell, got ${result.executed_price} vs ${decision.entry_price}`);
});

test('executePaperTrade: zero entry_price causes zero quantity rejection', async (t) => {
  const fakeClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { paper_capital: 10000 }, error: null }),
        }),
      }),
    }),
  };

  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => fakeClient },
  });

  const mod = await import(`./paper-trading-engine?case=${4}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 0,
    stop_loss: 0,
    take_profit: 0,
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
  assert.equal(result.error, 'Invalid entry price: 0');
  assert.equal(result.executed_quantity, 0);
});

test('executePaperTrade: negative entry_price causes zero quantity rejection', async (t) => {
  const fakeClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { paper_capital: 10000 }, error: null }),
        }),
      }),
    }),
  };

  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => fakeClient },
  });

  const mod = await import(`./paper-trading-engine?case=${5}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: -50000,
    stop_loss: 0,
    take_profit: 0,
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
  assert.equal(result.error, 'Invalid entry price: -50000');
});

test('executePaperTrade: DB insert failure is handled gracefully', async (t) => {
  const fakeClient = {
    from: (table: string) => {
      if (table === 'trading_settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { paper_capital: 10000 }, error: null }),
            }),
          }),
        };
      }
      // trades table
      return {
        insert: () => ({
          select: () => ({
            single: async () => ({ data: null, error: { message: 'DB constraint violation' } }),
          }),
        }),
      };
    },
    rpc: (_fn: string, _args: Record<string, unknown>) => ({
      single: async () => ({ data: null, error: { message: 'DB constraint violation' } }),
    }),
  };

  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => fakeClient },
  });

  const mod = await import(`./paper-trading-engine?case=${6}`);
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

  assert.equal(result.success, false);
  assert.ok(result.error?.includes('Failed to save paper trade'));
  assert.ok(result.error?.includes('DB constraint violation'));
  // Trade was calculated but not saved
  assert.ok(result.executed_quantity > 0);
  assert.equal(result.trade_id, null);
});
