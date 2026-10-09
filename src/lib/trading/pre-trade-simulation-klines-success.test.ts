// =============================================================================
// MIDAS — Pre-Trade Simulation Tests (fetchKlines failure / fully valid pass)
// Validates end-to-end simulation with DB queries and risk checks
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoordinatorDecision } from '@/lib/agents/types';

// Type for mock thenable query builder (fixes ESLint no-explicit-any errors)
type MockThenableQueryChain = {
  then: <T>(resolve: (value: { data: unknown[]; error: null; count: number }) => T) => Promise<T>;
  eq: () => MockThenableQueryChain;
  order: () => MockThenableQueryChain;
  gte: () => MockThenableQueryChain;
  limit: () => MockThenableQueryChain;
  single: () => Promise<{ data: unknown[]; error: null }>;
};

test('simulate: fetchKlines throwing is caught and fails simulation', async (t) => {
  const fakeClient = {
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'user-123', plan: 'pro' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'trading_settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { capital_usd: 10000 },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'trades') {
        // Chainable mock for trades table - typed to avoid no-explicit-any
        const tradesChain: MockThenableQueryChain = {
          then: async <T>(resolve: (value: { data: unknown[]; error: null; count: number }) => T) => resolve({ data: [], error: null, count: 0 }),
          eq: () => tradesChain,
          order: () => tradesChain,
          gte: () => tradesChain,
          limit: () => tradesChain,
          single: async () => ({ data: [], error: null }),
        };
        return {
          select: () => tradesChain,
        };
      }
      if (table === 'exchange_connections') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                limit: () => ({
                  single: async () => ({ data: { is_active: true }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'system_settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { trading_halted: false, halted_reason: null }, error: null }),
            }),
          }),
        };
      }
      return { select: () => ({}) };
    },
  };

  const mockRiskManager = class {
    checkAllLevels() {
      return { passed: true, failures: [] };
    }
  };

  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => fakeClient },
  });
  t.mock.module('./risk-manager', {
    exports: { RiskManager: mockRiskManager },
  });
  t.mock.module('@/lib/exchange/binance-public', {
    exports: {
      fetchKlines: async () => {
        throw new Error('Network error: ECONNREFUSED');
      },
    },
  });

  const mod = await import(`./pre-trade-simulation?case=${8}`);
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

  const result = await mod.simulate(decision, 'user-123');

  // Should fail closed without crashing
  assert.equal(result.passed, false);
  assert.equal(result.shield_passed, false);
  assert.ok(result.reasons.some((r: string) => r.includes('BTC crash-protection fetch failed')));
});

test('simulate: fully valid decision passes simulation', async (t) => {
  const fakeClient = {
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'user-123', plan: 'pro' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'trading_settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  capital_usd: 10000,
                  daily_loss_limit_usd: 100,
                  weekly_loss_limit_usd: 500,
                  monthly_loss_limit_usd: 2000,
                  max_position_size_pct: 5,
                  max_concurrent_positions: 10,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'trades') {
        // Chainable mock for trades table - typed to avoid no-explicit-any
        const tradesChain: MockThenableQueryChain = {
          then: async <T>(resolve: (value: { data: unknown[]; error: null; count: number }) => T) => resolve({ data: [], error: null, count: 0 }),
          eq: () => tradesChain,
          order: () => tradesChain,
          gte: () => tradesChain,
          limit: () => tradesChain,
          single: async () => ({ data: [], error: null }),
        };
        return {
          select: () => tradesChain,
        };
      }
      if (table === 'exchange_connections') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                limit: () => ({
                  single: async () => ({ data: { is_active: true }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'system_settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { trading_halted: false, halted_reason: null }, error: null }),
            }),
          }),
        };
      }
      return { select: () => ({}) };
    },
  };

  const mockRiskManager = class {
    checkAllLevels() {
      return { passed: true, failures: [] };
    }
  };

  t.mock.module('@/lib/supabase/server', {
    exports: { createServiceClient: () => fakeClient },
  });
  t.mock.module('./risk-manager', {
    exports: { RiskManager: mockRiskManager },
  });
  t.mock.module('@/lib/exchange/binance-public', {
    exports: {
      fetchKlines: async () => [
        { timestamp: Date.now() - 120_000, open: 50000, high: 50100, low: 49900, close: 50050, volume: 100 },
        { timestamp: Date.now() - 60_000, open: 50050, high: 50150, low: 49950, close: 50100, volume: 100 },
        { timestamp: Date.now(), open: 50100, high: 50200, low: 50000, close: 50150, volume: 100 },
      ],
    },
  });

  const mod = await import(`./pre-trade-simulation?case=${9}`);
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
    agent_results: [{ agent_name: 'test', signal: 'bullish', score: 70, confidence: 0.7, reasoning: 'test', data: {}, timestamp: new Date() }],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.simulate(decision, 'user-123');
  assert.equal(result.passed, true);
  assert.equal(result.reasons.length, 0);
  assert.equal(result.shield_passed, true);
  assert.equal(result.exchange_ready, true);
  assert.ok(result.data_quality_score >= 60);
  assert.ok(result.estimated_slippage_pct >= 0);
});
