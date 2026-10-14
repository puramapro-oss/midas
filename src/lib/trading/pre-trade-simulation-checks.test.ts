// =============================================================================
// MIDAS — Pre-Trade Simulation Helper Tests
// Validates checkDataQuality and estimateSlippage helper functions
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoordinatorDecision } from '@/lib/agents/types';

test('checkDataQuality: missing pair fails', async (t) => {
  const mockRiskManager = class {
    checkAllLevels() {
      return { passed: true, failures: [] };
    }
  };

  t.mock.module('@/lib/supabase/server', {
    namedExports: { createServiceClient: () => ({}) },
  });
  t.mock.module('./risk-manager', {
    namedExports: { RiskManager: mockRiskManager },
  });
  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: { fetchKlines: async () => [] },
  });

  const mod = await import(`./pre-trade-simulation?case=${1}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: '',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test',
    composite_score: 0.7,
    risk_reward_ratio: 2,
    agent_results: [{ agent_name: 'test', signal: 'bullish', score: 70, confidence: 0.7, reasoning: 'test', data: {}, timestamp: new Date() }],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = mod.checkDataQuality(decision);

  assert.equal(result.passed, false);
  assert.ok(result.reasons.includes('Missing trading pair'));
  assert.ok(result.score < 60);
});

test('checkDataQuality: zero entry_price fails', async (t) => {
  const mockRiskManager = class {
    checkAllLevels() {
      return { passed: true, failures: [] };
    }
  };

  t.mock.module('@/lib/supabase/server', {
    namedExports: { createServiceClient: () => ({}) },
  });
  t.mock.module('./risk-manager', {
    namedExports: { RiskManager: mockRiskManager },
  });
  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: { fetchKlines: async () => [] },
  });

  const mod = await import(`./pre-trade-simulation?case=${2}`);
  const decision: CoordinatorDecision = {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 0,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'smart-entry',
    confidence: 0.8,
    reasoning: 'test',
    composite_score: 0.7,
    risk_reward_ratio: 2,
    agent_results: [], // Empty to ensure score < 60 (100 - 30 for entry_price - 25 for no agents = 45)
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const result = mod.checkDataQuality(decision);

  assert.equal(result.passed, false);
  assert.ok(result.reasons.includes('Invalid entry price (must be > 0)'));
  assert.ok(result.score < 60);
});

test('estimateSlippage: major pairs get low slippage', async (t) => {
  const mockRiskManager = class {
    checkAllLevels() {
      return { passed: true, failures: [] };
    }
  };

  t.mock.module('@/lib/supabase/server', {
    namedExports: { createServiceClient: () => ({}) },
  });
  t.mock.module('./risk-manager', {
    namedExports: { RiskManager: mockRiskManager },
  });
  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: { fetchKlines: async () => [] },
  });

  const mod = await import(`./pre-trade-simulation?case=${3}`);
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
    composite_score: 0.7,
    risk_reward_ratio: 2,
    agent_results: [{ agent_name: 'test', signal: 'bullish', score: 70, confidence: 0.7, reasoning: 'test', data: {}, timestamp: new Date() }],
    approved_by_shield: true,
    created_at: Date.now(),
  };

  const slippage = mod.estimateSlippage(decision);

  assert.equal(slippage, 0.05); // Major pairs return 0.05%
});
