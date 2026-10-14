// =============================================================================
// MIDAS — Pre-Trade Simulation Tests (low confidence / hold action)
// Validates end-to-end simulation with DB queries and risk checks
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoordinatorDecision } from '@/lib/agents/types';

// Type for mock thenable query builder (fixes ESLint no-explicit-any errors)
type MockThenableQueryChain = {
  then: <T>(resolve: (value: { data: unknown[]; error: null }) => T) => Promise<T>;
  eq: () => MockThenableQueryChain;
  order: () => MockThenableQueryChain;
  gte: () => MockThenableQueryChain;
  limit: () => MockThenableQueryChain;
  single: () => Promise<{ data: unknown[]; error: null }>;
};

test('simulate: low confidence fails simulation', async (t) => {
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
                data: { paper_capital: 10000, capital_usd: 10000 },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'trades') {
        // Chainable mock for trades table - typed to avoid no-explicit-any
        const tradesChain: MockThenableQueryChain = {
          then: async <T>(resolve: (value: { data: unknown[]; error: null }) => T) => resolve({ data: [], error: null }),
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
    namedExports: { createServiceClient: () => fakeClient },
  });
  t.mock.module('./risk-manager', {
    namedExports: { RiskManager: mockRiskManager },
  });
  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlines: async () => [
        { timestamp: 1, open: 50000, high: 50100, low: 49900, close: 50050, volume: 100 },
        { timestamp: 2, open: 50050, high: 50150, low: 49950, close: 50100, volume: 100 },
      ],
    },
  });

  const mod = await import(`./pre-trade-simulation?case=${6}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.3, // Below 0.5 threshold
    reasoning: 'test',
    composite_score: 0.7,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.simulate(decision, 'user-123');

  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r: string) => r.includes('Confidence') && r.includes('below 50%')));
});

test('simulate: hold action fails simulation', async (t) => {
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
                data: { paper_capital: 10000, capital_usd: 10000 },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'trades') {
        // Chainable mock for trades table - typed to avoid no-explicit-any
        const tradesChain: MockThenableQueryChain = {
          then: async <T>(resolve: (value: { data: unknown[]; error: null }) => T) => resolve({ data: [], error: null }),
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
    namedExports: { createServiceClient: () => fakeClient },
  });
  t.mock.module('./risk-manager', {
    namedExports: { RiskManager: mockRiskManager },
  });
  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlines: async () => [
        { timestamp: 1, open: 50000, high: 50100, low: 49900, close: 50050, volume: 100 },
        { timestamp: 2, open: 50050, high: 50150, low: 49950, close: 50100, volume: 100 },
      ],
    },
  });

  const mod = await import(`./pre-trade-simulation?case=${7}`);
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
    composite_score: 0.7,
    risk_reward_ratio: 2,
    agent_results: [],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = await mod.simulate(decision, 'user-123');

  assert.equal(result.passed, false);
  assert.ok(result.reasons.includes('A paper operation requires buy or sell'));
});
