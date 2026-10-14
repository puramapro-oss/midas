// =============================================================================
// MIDAS — Coordinator BRIEF RULE Tests (Shield veto, confluences, composite score)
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

// --- BRIEF RULE Tests ---

test('BRIEF RULE 6: Shield veto forces hold (before D2=A)', async (t) => {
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
          approved: false,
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

  let claudeCalled = false;
  t.mock.module('@/lib/ai/claude-client', {
    namedExports: {
      askClaudeJSON: async () => {
        claudeCalled = true;
        return {
          action: 'buy',
          entry_price: 50000,
          stop_loss: 48000,
          take_profit: 54000,
          position_size_pct: 3,
          strategy: 'Test',
          reasoning: 'Claude says buy',
          risk_reward_ratio: 2.0,
        };
      },
    },
  });

  const { coordinate } = await import(`./coordinator.ts?case=${4}`);

  const result = await coordinate(coordinatorInput());

  assert.ok(claudeCalled, 'Claude should still be called');
  // Internal reasoning should mention VETO (before D2=A wraps it)
  assert.ok(result.reasoning.includes('VETO') || result.reasoning.includes('SHIELD'));
  // D2=A still applies at the end
  assert.equal(result.action, 'hold');
});

test('BRIEF RULE 7: Confluences <4 forces hold', async (t) => {
  t.mock.module('@/lib/agents/technical-agent', {
    namedExports: { analyzeTechnical: async () => mockAgentResult('technical', 'bullish', 0.8, 0.9) },
  });
  t.mock.module('@/lib/agents/sentiment-agent', {
    namedExports: { analyzeSentiment: async () => mockAgentResult('sentiment', 'neutral', 0, 0.5) },
  });
  t.mock.module('@/lib/agents/onchain-agent', {
    namedExports: { analyzeOnChain: async () => mockAgentResult('onchain', 'neutral', 0, 0.5) },
  });
  t.mock.module('@/lib/agents/calendar-agent', {
    namedExports: { analyzeCalendar: async () => mockAgentResult('calendar', 'neutral', 0, 0.5) },
  });
  t.mock.module('@/lib/agents/pattern-agent', {
    namedExports: { analyzePatterns: async () => mockAgentResult('pattern', 'neutral', 0, 0.5) },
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
    namedExports: { calculateCompositeScore: () => ({ score: 0.85, confidence: 0.88 }) },
  });
  t.mock.module('@/lib/ai/confluence-scoring', {
    namedExports: {
      analyzeConfluences: () => ({
        points: [{ source: 'technical', signal: 'bullish', weight: 1 }],
        total_bullish: 1,
        total_bearish: 0,
        min_required: 4,
        met: false, // Only 1 confluence
      }),
      getDominantDirection: () => 'neutral',
      getConfluenceMultiplier: () => 0,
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
        reasoning: 'Claude says buy',
        risk_reward_ratio: 2.0,
      }),
    },
  });

  const { coordinate } = await import(`./coordinator.ts?case=${5}`);

  const result = await coordinate(coordinatorInput());

  assert.ok(result.reasoning.includes('Confluences insuffisantes') || result.reasoning.includes('confluence'));
  assert.equal(result.action, 'hold');
});

test('BRIEF RULE 1: Composite score <70% forces hold', async (t) => {
  t.mock.module('@/lib/agents/technical-agent', {
    namedExports: { analyzeTechnical: async () => mockAgentResult('technical', 'bullish', 0.3, 0.6) },
  });
  t.mock.module('@/lib/agents/sentiment-agent', {
    namedExports: { analyzeSentiment: async () => mockAgentResult('sentiment', 'bullish', 0.2, 0.5) },
  });
  t.mock.module('@/lib/agents/onchain-agent', {
    namedExports: { analyzeOnChain: async () => mockAgentResult('onchain', 'neutral', 0, 0.5) },
  });
  t.mock.module('@/lib/agents/calendar-agent', {
    namedExports: { analyzeCalendar: async () => mockAgentResult('calendar', 'neutral', 0, 0.5) },
  });
  t.mock.module('@/lib/agents/pattern-agent', {
    namedExports: { analyzePatterns: async () => mockAgentResult('pattern', 'neutral', 0, 0.5) },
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
    namedExports: { calculateCompositeScore: () => ({ score: 0.65, confidence: 0.6 }) }, // 65% < 70%
  });
  t.mock.module('@/lib/ai/confluence-scoring', {
    namedExports: {
      analyzeConfluences: () => ({ points: [], total_bullish: 4, total_bearish: 0, min_required: 4, met: true }),
      getDominantDirection: () => 'bullish',
      getConfluenceMultiplier: () => 1.0,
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
        reasoning: 'Claude says buy',
        risk_reward_ratio: 2.0,
      }),
    },
  });

  const { coordinate } = await import(`./coordinator.ts?case=${6}`);

  const result = await coordinate(coordinatorInput());

  assert.ok(result.reasoning.includes('Score composite') || result.reasoning.includes('65'));
  assert.equal(result.action, 'hold');
});
