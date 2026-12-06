// =============================================================================
// MIDAS — Coordinator D2=A Guard Tests (MOST CRITICAL)
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle, AgentResult } from '@/lib/agents/types';
import type { CoordinatorInput } from './coordinator';
import type { AgentWeights } from './dynamic-weighting';

// --- Test Fixtures ---

function candles(count = 100, basePrice = 50000): Candle[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => ({
    timestamp: now - (count - i) * 60_000,
    open: basePrice,
    high: basePrice + 200,
    low: basePrice - 200,
    close: basePrice + 100,
    volume: 1000000,
  }));
}

function coordinatorInput(overrides: Partial<CoordinatorInput> = {}): CoordinatorInput {
  return {
    pair: 'BTC/USDT',
    candles: candles(),
    account_balance: 10000,
    current_drawdown_pct: 0,
    open_positions: 0,
    daily_trades_count: 0,
    daily_drawdown_pct: 0,
    weekly_drawdown_pct: 0,
    current_token_exposure_pct: 0,
    max_correlation_with_open_positions: 0,
    ...overrides,
  };
}

function mockAgentResult(name: string, signal: 'bullish' | 'bearish' | 'neutral', score: number, confidence: number): AgentResult {
  return {
    agent_name: name,
    signal,
    score,
    confidence,
    reasoning: `${name} test reasoning`,
    data: name === 'technical' ? { regime: 'ranging', atr_value: 500, ema_200: 49000 } : {},
    timestamp: new Date(),
  };
}

// --- D2=A Guard Tests (MOST CRITICAL) ---

test('D2=A guard: UNCONDITIONALLY returns hold with zeros regardless of internal computation', async (t) => {
  // Mock all agent dependencies
  t.mock.module('@/lib/agents/technical-agent', {
    namedExports: {
      analyzeTechnical: async () => mockAgentResult('technical', 'bullish', 0.8, 0.9),
    },
  });
  t.mock.module('@/lib/agents/sentiment-agent', {
    namedExports: {
      analyzeSentiment: async () => mockAgentResult('sentiment', 'bullish', 0.7, 0.8),
    },
  });
  t.mock.module('@/lib/agents/onchain-agent', {
    namedExports: {
      analyzeOnChain: async () => mockAgentResult('onchain', 'bullish', 0.6, 0.7),
    },
  });
  t.mock.module('@/lib/agents/calendar-agent', {
    namedExports: {
      analyzeCalendar: async () => mockAgentResult('calendar', 'neutral', 0, 0.5),
    },
  });
  t.mock.module('@/lib/agents/pattern-agent', {
    namedExports: {
      analyzePatterns: async () => mockAgentResult('pattern', 'bullish', 0.75, 0.85),
    },
  });
  t.mock.module('@/lib/agents/risk-agent', {
    namedExports: {
      analyzeRisk: async () => ({
        ...mockAgentResult('risk', 'neutral', 0, 0.95),
        data: {
          approved: true,
          checks: [],
          passed_count: 9,
          failed_count: 0,
          critical_failures: 0,
          max_position_size_pct: 5,
          suggested_leverage: 2,
          risk_level: 'low',
          drawdown_limit_pct: 15,
        },
      }),
    },
  });
  t.mock.module('@/lib/ai/scoring', {
    namedExports: {
      calculateCompositeScore: () => ({ score: 0.85, confidence: 0.88 }),
    },
  });
  t.mock.module('@/lib/ai/confluence-scoring', {
    namedExports: {
      analyzeConfluences: () => ({
        points: [
          { source: 'technical', signal: 'bullish', weight: 1 },
          { source: 'sentiment', signal: 'bullish', weight: 1 },
          { source: 'onchain', signal: 'bullish', weight: 1 },
          { source: 'pattern', signal: 'bullish', weight: 1 },
        ],
        total_bullish: 4,
        total_bearish: 0,
        min_required: 4,
        met: true,
      }),
      getDominantDirection: () => 'bullish',
      getConfluenceMultiplier: () => 1.5,
    },
  });
  t.mock.module('@/lib/ai/dynamic-weighting', {
    namedExports: {
      calculateFinalWeights: () => ({
        technical: 0.3,
        sentiment: 0.2,
        onchain: 0.2,
        calendar: 0.1,
        pattern: 0.2,
      }),
      weightsToRecord: (w: AgentWeights) => w,
    },
  });
  t.mock.module('@/lib/ai/claude-client', {
    namedExports: {
      askClaudeJSON: async () => ({
        action: 'buy',
        entry_price: 50000,
        stop_loss: 48000,
        take_profit: 54000,
        position_size_pct: 3,
        strategy: 'Strong bullish confluence',
        reasoning: 'All agents bullish, high composite score',
        risk_reward_ratio: 2.0,
      }),
    },
  });

  const { coordinate } = await import(`./coordinator.ts?case=${1}`);

  const result = await coordinate(coordinatorInput());

  // D2=A guard MUST override everything
  assert.equal(result.action, 'hold', 'D2=A: action MUST be hold');
  assert.equal(result.entry_price, 0, 'D2=A: entry_price MUST be 0');
  assert.equal(result.stop_loss, 0, 'D2=A: stop_loss MUST be 0');
  assert.equal(result.take_profit, 0, 'D2=A: take_profit MUST be 0');
  assert.equal(result.position_size_pct, 0, 'D2=A: position_size_pct MUST be 0');
  assert.equal(result.strategy, 'education_only', 'D2=A: strategy MUST be education_only');
  assert.equal(result.risk_reward_ratio, 0, 'D2=A: risk_reward_ratio MUST be 0');

  // Only these survive from internal computation
  assert.ok(result.composite_score > 0, 'composite_score should survive');
  assert.ok(result.confidence > 0, 'confidence should survive');
  assert.ok(result.reasoning.includes('Synthèse éducative'), 'reasoning should be wrapped');
  assert.equal(result.approved_by_shield, true, 'approved_by_shield should survive');
  assert.ok(result.agent_results.length > 0, 'agent_results should survive');
  assert.equal(result.analysis_evidence?.availability, 'unknown');
  assert.equal(result.analysis_evidence?.confidence_kind, 'heuristic_uncalibrated');
  assert.equal(result.analysis_evidence?.completion_verified, false);
  assert.equal(result.analysis_evidence?.model_status, 'returned_unverified');
  assert.equal(result.analysis_evidence?.price_state, 'not_applicable_education_only');
  assert.equal(result.analysis_evidence?.latency.provider_ms, null);
  assert.ok((result.analysis_evidence?.latency.local_total_ms ?? -1) >= 0);
});

test('D2=A guard: applies even when Claude suggests SELL', async (t) => {
  t.mock.module('@/lib/agents/technical-agent', {
    namedExports: { analyzeTechnical: async () => mockAgentResult('technical', 'bearish', -0.8, 0.9) },
  });
  t.mock.module('@/lib/agents/sentiment-agent', {
    namedExports: { analyzeSentiment: async () => mockAgentResult('sentiment', 'bearish', -0.7, 0.8) },
  });
  t.mock.module('@/lib/agents/onchain-agent', {
    namedExports: { analyzeOnChain: async () => mockAgentResult('onchain', 'bearish', -0.6, 0.7) },
  });
  t.mock.module('@/lib/agents/calendar-agent', {
    namedExports: { analyzeCalendar: async () => mockAgentResult('calendar', 'neutral', 0, 0.5) },
  });
  t.mock.module('@/lib/agents/pattern-agent', {
    namedExports: { analyzePatterns: async () => mockAgentResult('pattern', 'bearish', -0.75, 0.85) },
  });
  t.mock.module('@/lib/agents/risk-agent', {
    namedExports: {
      analyzeRisk: async () => ({
        ...mockAgentResult('risk', 'neutral', 0, 0.95),
        data: {
          approved: true,
          checks: [],
          passed_count: 9,
          failed_count: 0,
          critical_failures: 0,
          max_position_size_pct: 5,
          suggested_leverage: 2,
          risk_level: 'low',
          drawdown_limit_pct: 15,
        },
      }),
    },
  });
  t.mock.module('@/lib/ai/scoring', {
    namedExports: { calculateCompositeScore: () => ({ score: -0.85, confidence: 0.88 }) },
  });
  t.mock.module('@/lib/ai/confluence-scoring', {
    namedExports: {
      analyzeConfluences: () => ({ points: [], total_bullish: 0, total_bearish: 4, min_required: 4, met: true }),
      getDominantDirection: () => 'bearish',
      getConfluenceMultiplier: () => 1.5,
    },
  });
  t.mock.module('@/lib/ai/dynamic-weighting', {
    namedExports: {
      calculateFinalWeights: () => ({ technical: 0.3, sentiment: 0.2, onchain: 0.2, calendar: 0.1, pattern: 0.2 }),
      weightsToRecord: (w: AgentWeights) => w,
    },
  });
  t.mock.module('@/lib/ai/claude-client', {
    namedExports: {
      askClaudeJSON: async () => ({
        action: 'sell',
        entry_price: 50000,
        stop_loss: 52000,
        take_profit: 46000,
        position_size_pct: 3,
        strategy: 'Strong bearish confluence',
        reasoning: 'All agents bearish',
        risk_reward_ratio: 2.0,
      }),
    },
  });

  const { coordinate } = await import(`./coordinator.ts?case=${2}`);

  const result = await coordinate(coordinatorInput());

  // D2=A guard still forces hold
  assert.equal(result.action, 'hold');
  assert.equal(result.entry_price, 0);
  assert.equal(result.stop_loss, 0);
  assert.equal(result.take_profit, 0);
  assert.equal(result.position_size_pct, 0);
});

test('D2=A guard: applies even when shield rejects', async (t) => {
  t.mock.module('@/lib/agents/technical-agent', {
    namedExports: { analyzeTechnical: async () => mockAgentResult('technical', 'bullish', 0.8, 0.9) },
  });
  t.mock.module('@/lib/agents/sentiment-agent', {
    namedExports: { analyzeSentiment: async () => mockAgentResult('sentiment', 'bullish', 0.7, 0.8) },
  });
  t.mock.module('@/lib/agents/onchain-agent', {
    namedExports: { analyzeOnChain: async () => mockAgentResult('onchain', 'bullish', 0.6, 0.7) },
  });
  t.mock.module('@/lib/agents/calendar-agent', {
    namedExports: { analyzeCalendar: async () => mockAgentResult('calendar', 'neutral', 0, 0.5) },
  });
  t.mock.module('@/lib/agents/pattern-agent', {
    namedExports: { analyzePatterns: async () => mockAgentResult('pattern', 'bullish', 0.75, 0.85) },
  });
  t.mock.module('@/lib/agents/risk-agent', {
    namedExports: {
      analyzeRisk: async () => ({
        ...mockAgentResult('risk', 'bearish', -1, 0.95),
        data: {
          approved: false, // Shield rejects
          checks: [],
          passed_count: 5,
          failed_count: 4,
          critical_failures: 2,
          max_position_size_pct: 0,
          suggested_leverage: 1,
          risk_level: 'extreme',
          drawdown_limit_pct: 0,
        },
      }),
    },
  });
  t.mock.module('@/lib/ai/scoring', {
    namedExports: { calculateCompositeScore: () => ({ score: 0.85, confidence: 0.88 }) },
  });
  t.mock.module('@/lib/ai/confluence-scoring', {
    namedExports: {
      analyzeConfluences: () => ({ points: [], total_bullish: 4, total_bearish: 0, min_required: 4, met: true }),
      getDominantDirection: () => 'bullish',
      getConfluenceMultiplier: () => 1.5,
    },
  });
  t.mock.module('@/lib/ai/dynamic-weighting', {
    namedExports: {
      calculateFinalWeights: () => ({ technical: 0.3, sentiment: 0.2, onchain: 0.2, calendar: 0.1, pattern: 0.2 }),
      weightsToRecord: (w: AgentWeights) => w,
    },
  });
  t.mock.module('@/lib/ai/claude-client', {
    namedExports: {
      askClaudeJSON: async () => ({
        action: 'buy',
        entry_price: 50000,
        stop_loss: 48000,
        take_profit: 54000,
        position_size_pct: 3,
        strategy: 'Test',
        reasoning: 'Test',
        risk_reward_ratio: 2.0,
      }),
    },
  });

  const { coordinate } = await import(`./coordinator.ts?case=${3}`);

  const result = await coordinate(coordinatorInput());

  // D2=A still applies
  assert.equal(result.action, 'hold');
  assert.equal(result.approved_by_shield, false); // This survives
});
