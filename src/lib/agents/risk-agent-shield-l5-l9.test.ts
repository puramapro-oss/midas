// =============================================================================
// MIDAS — Risk Agent Tests (SHIELD L5-L9 + Helpers)
// Market Regime, Spread, Signal Quality, Anti-Manipulation, Correlation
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

test('L5 Market Regime: hard blocks crash, cautions on high volatility/strong bear (critical for crash)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${1}`);

  // Crash regime → critical failure
  let result = await analyzeRisk(riskParams({ regime: 'crash' }));
  let riskData = result.data as RiskData;
  assert.equal(riskData.checks[4].passed, false);
  assert.equal(riskData.checks[4].severity, 'critical');
  assert.ok(riskData.checks[4].message.includes('BLOQUE'));
  assert.ok(riskData.checks[4].message.includes('crash'));

  // High volatility / strong bear → passes but with medium severity warning
  result = await analyzeRisk(riskParams({ regime: 'high_volatility' }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[4].passed, true);
  assert.equal(riskData.checks[4].severity, 'medium');
  assert.ok(riskData.checks[4].message.includes('PRUDENCE'));

  result = await analyzeRisk(riskParams({ regime: 'strong_bear' }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[4].passed, true);
  assert.equal(riskData.checks[4].severity, 'medium');

  // Favorable regime
  result = await analyzeRisk(riskParams({ regime: 'strong_bull' }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[4].passed, true);
  assert.equal(riskData.checks[4].severity, 'low');
  assert.ok(riskData.checks[4].message.includes('favorables'));
});

test('L6 Spread Check: tolerates normal ranges, rejects extreme volatility (medium severity)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${2}`);

  // Normal candles
  let result = await analyzeRisk(riskParams());
  let riskData = result.data as RiskData;
  assert.equal(riskData.checks[5].passed, true);

  // Insufficient data
  result = await analyzeRisk(riskParams({ candles: [] }));
  riskData = result.data as RiskData;
  assert.equal(riskData.approved, false);
  assert.equal(riskData.checks.length, 1);
  assert.equal(riskData.critical_failures, 1);

  // Extreme range (simulating high spread)
  const extremeCandles: Candle[] = [{
    timestamp: Date.now(),
    open: 50000,
    high: 55000,
    low: 45000,
    close: 50000,
    volume: 1000000,
  }];
  result = await analyzeRisk(riskParams({ candles: extremeCandles }));
  riskData = result.data as RiskData;
  // Range = (55000 - 45000) / 50000 = 20% which is > MAX_SPREAD_PCT * 3 = 1.5%
  assert.equal(riskData.checks[5].passed, false);
  assert.ok(riskData.checks[5].message.includes('Range trop eleve'));
});

test('L7 Signal Quality: enforces minimum composite score and confidence (high severity)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${3}`);

  // Good signal
  let result = await analyzeRisk(riskParams({
    composite_score: 0.8,
    confidence: 0.8,
  }));
  let riskData = result.data as RiskData;
  assert.equal(riskData.checks[6].passed, true);

  // Low composite score (MIN_COMPOSITE_SCORE = 0.2)
  result = await analyzeRisk(riskParams({
    composite_score: 0.15,
    confidence: 0.8,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[6].passed, false);
  assert.ok(riskData.checks[6].message.includes('Signal insuffisant'));

  // Low confidence (MIN_CONFIDENCE = 0.4)
  result = await analyzeRisk(riskParams({
    composite_score: 0.8,
    confidence: 0.3,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[6].passed, false);

  // Both low
  result = await analyzeRisk(riskParams({
    composite_score: 0.1,
    confidence: 0.2,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[6].passed, false);
});

test('L8 Anti-Manipulation: blocks likely manipulated markets (critical)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${4}`);

  // Insufficient data (<30 candles)
  let result = await analyzeRisk(riskParams({ candles: candles(20) }));
  let riskData = result.data as RiskData;
  assert.equal(riskData.checks[7].passed, true); // Ignored
  assert.ok(riskData.checks[7].message.includes('Historique insuffisant'));

  // Normal market (≥30 candles with organic movement)
  result = await analyzeRisk(riskParams({ candles: candles(100) }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[7].passed, true);
  assert.ok(riskData.checks[7].message.includes('Manipulation:'));

  // Note: Testing actual manipulation detection would require crafting specific
  // candle patterns that trigger detectManipulation() to return 'likely_manipulated'.
  // That's a unit test for manipulation-detector.ts itself, not the shield integration.
  // Here we just verify the shield calls it and respects the result.
});

test('L9 Correlation Veto: blocks highly correlated trades (high severity)', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${5}`);

  // No correlation data
  let result = await analyzeRisk(riskParams({
    max_correlation_with_open_positions: undefined,
  }));
  let riskData = result.data as RiskData;
  assert.equal(riskData.checks[8].passed, true); // Ignored
  assert.ok(riskData.checks[8].message.includes('Pas de données'));

  // Low correlation (acceptable)
  result = await analyzeRisk(riskParams({
    max_correlation_with_open_positions: 0.5,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[8].passed, true);

  // High correlation (MAX_CORRELATION = 0.9)
  result = await analyzeRisk(riskParams({
    max_correlation_with_open_positions: 0.95,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[8].passed, false);
  assert.ok(riskData.checks[8].message.includes('BLOQUE'));
  assert.ok(riskData.checks[8].message.includes('95%'));

  // Exactly at threshold (boundary)
  result = await analyzeRisk(riskParams({
    max_correlation_with_open_positions: 0.9,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.checks[8].passed, false); // >= threshold fails
});

test('SHIELD calculates correct max_position_size_pct based on regime and drawdown', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${6}`);

  // Strong bull regime (limit 5%) with no drawdown
  let result = await analyzeRisk(riskParams({
    regime: 'strong_bull',
    current_drawdown_pct: 0,
  }));
  let riskData = result.data as RiskData;
  // max = min(MAX_POSITION_SIZE_PCT=5, REGIME_POSITION_LIMITS[strong_bull]=5) * (1 - 0/15) = 5 * 1 = 5
  assert.equal(riskData.max_position_size_pct, 5);

  // Strong bull with 7.5% drawdown (50% of max 15%)
  result = await analyzeRisk(riskParams({
    regime: 'strong_bull',
    current_drawdown_pct: 7.5,
  }));
  riskData = result.data as RiskData;
  // drawdownFactor = 1 - 7.5/15 = 0.5
  // max = 5 * 0.5 = 2.5
  assert.equal(riskData.max_position_size_pct, 2.5);

  // Ranging regime (limit 2%) with no drawdown
  result = await analyzeRisk(riskParams({
    regime: 'ranging',
    current_drawdown_pct: 0,
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.max_position_size_pct, 2);
});

test('SHIELD assigns correct risk_level based on failures', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${7}`);

  // No failures → low
  let result = await analyzeRisk(riskParams());
  let riskData = result.data as RiskData;
  assert.equal(riskData.risk_level, 'low');

  // 1 non-critical failure → medium
  result = await analyzeRisk(riskParams({
    composite_score: 0.15, // Fails L7
  }));
  riskData = result.data as RiskData;
  assert.equal(riskData.failed_count, 1);
  assert.equal(riskData.critical_failures, 0);
  assert.equal(riskData.risk_level, 'medium');

  // 2+ non-critical failures → high
  result = await analyzeRisk(riskParams({
    composite_score: 0.15, // Fails L7
    take_profit: 50500, // Fails L3: risk=1000 (default stop_loss 49000), reward=500 -> R/R 0.5, too low
  }));
  riskData = result.data as RiskData;
  assert.ok(riskData.failed_count >= 2);
  assert.equal(riskData.critical_failures, 0);
  assert.equal(riskData.risk_level, 'high');

  // Any critical failure → extreme
  result = await analyzeRisk(riskParams({
    current_drawdown_pct: 20, // Fails L1 critical
  }));
  riskData = result.data as RiskData;
  assert.ok(riskData.critical_failures > 0);
  assert.equal(riskData.risk_level, 'extreme');
});

test('SHIELD returns correct AgentResult structure', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${8}`);

  const result = await analyzeRisk(riskParams());

  assert.equal(result.agent_name, 'risk');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  assert.equal(typeof result.score, 'number');
  assert.equal(typeof result.confidence, 'number');
  assert.equal(result.confidence, 0.95); // Shield is always 95% confident
  assert.ok(result.reasoning.includes('MIDAS SHIELD'));
  assert.ok(result.data);
  assert.ok(result.timestamp instanceof Date);
});

test('SHIELD signal is neutral when approved, bearish when rejected', async (_t) => {
  const { analyzeRisk } = await import(`./risk-agent.ts?case=${9}`);

  // Approved
  let result = await analyzeRisk(riskParams());
  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);

  // Rejected
  result = await analyzeRisk(riskParams({
    regime: 'crash', // Critical failure
  }));
  assert.equal(result.signal, 'bearish');
  assert.equal(result.score, -1);
});
