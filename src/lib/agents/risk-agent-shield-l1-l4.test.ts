// =============================================================================
// MIDAS — Risk Agent Tests (SHIELD L1-L4)
// Drawdown Limits, Position Size, R/R Ratio, Daily Limits
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { RiskParams, RiskData } from '@/lib/types/risk';
import type { Candle, MarketRegime } from '@/lib/agents/types';

// --- Test Fixtures ---

function candles(count = 100): Candle[] {
  const base = 50000;
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => ({
    timestamp: now - (count - i) * 60_000,
    open: base + Math.sin(i / 10) * 500,
    high: base + Math.sin(i / 10) * 500 + 200,
    low: base + Math.sin(i / 10) * 500 - 200,
    close: base + Math.sin(i / 10) * 500 + 100,
    volume: 1000000,
  }));
}

function riskParams(overrides: Partial<RiskParams> = {}): RiskParams {
  return {
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 54000,
    position_size_pct: 2,
    account_balance: 10000,
    current_drawdown_pct: 0,
    daily_drawdown_pct: 0,
    weekly_drawdown_pct: 0,
    open_positions: 0,
    daily_trades_count: 0,
    regime: 'ranging' as MarketRegime,
    candles: candles(),
    composite_score: 0.8,
    confidence: 0.8,
    max_correlation_with_open_positions: 0,
    ...overrides,
  };
}

// --- Tests ---

test('SHIELD approves a fully valid trade (all 9 levels pass)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${1}`);
  const result = await analyzeRisk(riskParams());
  const riskData = result.data as RiskData;

  assert.equal(riskData.approved, true, 'Should approve when all checks pass');
  assert.equal(riskData.passed_count, 9, 'All 9 checks should pass');
  assert.equal(riskData.failed_count, 0);
  assert.equal(riskData.critical_failures, 0);
  assert.equal(riskData.risk_level, 'low');
});

test('SHIELD invariant: approved = criticalFailures===0 AND failedCount<=1', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${2}`);

  // Case 1: 0 critical, 0 non-critical → approved
  let result = await analyzeRisk(riskParams());
  let riskData = result.data as RiskData;
  assert.equal(riskData.critical_failures, 0);
  assert.equal(riskData.failed_count, 0);
  assert.equal(riskData.approved, true);

  // Case 2: 0 critical, 1 non-critical → approved (boundary)
  result = await analyzeRisk(riskParams({
    composite_score: 0.15, // Fails L7 (high severity, not critical)
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.critical_failures, 0);
  assert.equal(riskData.failed_count, 1);
  assert.equal(riskData.approved, true, 'Should approve with exactly 1 non-critical failure');

  // Case 3: 0 critical, 2 non-critical → rejected (boundary violation)
  result = await analyzeRisk(riskParams({
    composite_score: 0.15, // Fails L7 (high) - score check
    stop_loss: 49000, // Risk = 1000
    take_profit: 50500, // Reward = 500 → R/R = 0.5 < 2.0 → fails L3 (high severity)
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.critical_failures, 0);
  assert.ok(riskData.failed_count >= 2, `Expected >=2 failures, got ${riskData.failed_count}`);
  assert.equal(riskData.approved, false, 'Should reject with 2+ non-critical failures');

  // Case 4: 1 critical → rejected regardless of non-critical count
  result = await analyzeRisk(riskParams({
    current_drawdown_pct: 20, // Exceeds MAX_DRAWDOWN_PCT=15 → L1 critical failure
  }));
  riskData = result.data as RiskData;
  assert.ok(riskData.critical_failures > 0);
  assert.equal(riskData.approved, false, 'Should reject with any critical failure');
});

test('L1 Drawdown Limit: blocks on excessive daily/weekly/total drawdown (critical)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${3}`);

  // Daily drawdown exceeds 3%
  let result = await analyzeRisk(riskParams({ daily_drawdown_pct: 3.5 }));
  let riskData = result.data as RiskData;
  assert.equal(riskData.approved, false);
  assert.ok(riskData.checks[0].message.includes('24h'));

  // Weekly drawdown exceeds 7%
  result = await analyzeRisk(riskParams({ weekly_drawdown_pct: 8 }));
  riskData = result.data as RiskData;
  assert.equal(riskData.approved, false);
  assert.ok(riskData.checks[0].message.includes('7j'));

  // Total drawdown exceeds 15%
  result = await analyzeRisk(riskParams({ current_drawdown_pct: 16 }));
  riskData = result.data as RiskData;
  assert.equal(riskData.approved, false);
  assert.ok(riskData.checks[0].message.includes('total'));

  // All within limits
  result = await analyzeRisk(riskParams({
    daily_drawdown_pct: 2,
    weekly_drawdown_pct: 5,
    current_drawdown_pct: 10,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[0].passed, true);
});

test('L2 Position Size: respects regime limits (critical)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${4}`);

  // Strong bull allows 5%, ranging allows 2%
  let result = await analyzeRisk(riskParams({
    regime: 'strong_bull',
    position_size_pct: 4, // Within 5%
  }));
  let riskData = result.data as RiskData;
  assert.equal(riskData.checks[1].passed, true);

  result = await analyzeRisk(riskParams({
    regime: 'ranging',
    position_size_pct: 3, // Exceeds 2% for ranging
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[1].passed, false);
  assert.ok(riskData.checks[1].message.includes('regime'));

  // Crash regime allows 0% (hard block)
  result = await analyzeRisk(riskParams({
    regime: 'crash',
    position_size_pct: 1,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[1].passed, false);
});

test('L3 Risk/Reward Ratio: enforces 2.0 minimum (high severity)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${5}`);

  // R/R = (54000 - 50000) / (50000 - 49000) = 4000 / 1000 = 4.0 ✓
  let result = await analyzeRisk(riskParams({
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 54000,
  }));
  let riskData = result.data as RiskData;
  assert.equal(riskData.checks[2].passed, true);
  assert.ok(riskData.checks[2].message.includes('4.00'));

  // R/R = (51500 - 50000) / (50000 - 49000) = 1500 / 1000 = 1.5 < 2.0 ✗
  result = await analyzeRisk(riskParams({
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 51500,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[2].passed, false);
  assert.ok(riskData.checks[2].message.includes('1.50'));

  // Zero risk (SL = entry) is invalid before the nine-level calculation.
  result = await analyzeRisk(riskParams({
    entry_price: 50000,
    stop_loss: 50000,
    take_profit: 52000,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.approved, false);
  assert.equal(riskData.checks.length, 1);
  assert.equal(riskData.critical_failures, 1);
});

test('L4 Daily Limits: blocks when trade or position limits reached (high severity)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${6}`);

  // MAX_DAILY_TRADES = 10
  let result = await analyzeRisk(riskParams({ daily_trades_count: 10 }));
  let riskData = result.data as RiskData;
  assert.equal(riskData.checks[3].passed, false);
  assert.ok(riskData.checks[3].message.includes('Limite'));

  // MAX_OPEN_POSITIONS = 5
  result = await analyzeRisk(riskParams({ open_positions: 5 }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[3].passed, false);

  // Within limits
  result = await analyzeRisk(riskParams({
    daily_trades_count: 8,
    open_positions: 3,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[3].passed, true);
});
