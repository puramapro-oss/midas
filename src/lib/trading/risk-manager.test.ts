import test from 'node:test';
import assert from 'node:assert/strict';
import { RiskManager, type UserProfile, type OpenPosition, type TradeHistory } from './risk-manager.ts';
import type { CoordinatorDecision } from '@/lib/agents/types';

const PROFILE: UserProfile = {
  id: 'user-1',
  plan: 'free',
  daily_loss_limit_usd: 100,
  weekly_loss_limit_usd: 500,
  monthly_loss_limit_usd: 2000,
  max_position_size_pct: 2,
  max_concurrent_positions: 5,
  capital_usd: 10_000,
};

function decision(overrides: Partial<CoordinatorDecision> = {}): CoordinatorDecision {
  return {
    action: 'buy',
    pair: 'BTC/USDT',
    entry_price: 100,
    stop_loss: 95,
    take_profit: 112,
    confidence: 0.8,
    composite_score: 0.75,
    position_size_pct: 2,
    strategy: 'test',
    reasoning: 'test',
    agent_results: [],
    risk_reward_ratio: 2.4,
    approved_by_shield: true,
    created_at: Date.now(),
    ...overrides,
  };
}

test('a valid decision with no history passes all 9 levels (default config)', () => {
  const rm = new RiskManager();
  const result = rm.checkAllLevels(decision(), PROFILE, []);
  assert.equal(result.passed, true, result.failures.join('; '));
  assert.deepEqual(result.failures, []);
});

test('checkAllLevels aggregates failures from several levels at once', () => {
  // L1 (position size > config max) ET L6 (position déjà blacklistée n'y est
  // pas, mais exposition par-token dépassée) échouent simultanément.
  const rm = new RiskManager();
  const openPositions: OpenPosition[] = [
    { id: 'p1', symbol: 'BTC/USDT', side: 'buy', entry_price: 100, current_price: 100,
      quantity: 1, unrealized_pnl: 0, leverage: 1, allocation_pct: 19, opened_at: Date.now() },
  ];
  const result = rm.checkAllLevels(decision({ position_size_pct: 3 }), PROFILE, openPositions);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((f) => f.includes('L1 Position Sizing')));
  assert.ok(result.failures.some((f) => f.includes('exposure')));
});

test('every failing level contributes its own message — none is swallowed', () => {
  // Deliberately break several independent levels at once:
  // L1 (oversized), L2 (zero stop loss), L3 (R/R below minimum).
  const rm = new RiskManager();
  const badDecision = decision({ position_size_pct: 50, stop_loss: 0, take_profit: 101 });
  const result = rm.checkAllLevels(badDecision, PROFILE, []);
  assert.equal(result.passed, false);
  assert.ok(result.failures.length >= 3, `expected >= 3 independent failures, got ${result.failures.length}`);
});

test('a custom shield config override is actually applied, not ignored', () => {
  // min_risk_reward raised to 10 -- the otherwise-valid fixture decision
  // (R/R 2.4) must now fail L3 specifically because of the override.
  const rm = new RiskManager({ min_risk_reward: 10 });
  const result = rm.checkAllLevels(decision(), PROFILE, []);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((f) => /Risk\/Reward/i.test(f)));
});

test('L4 circuit breaker (consecutive losses) blocks via the orchestrator', () => {
  const now = Date.now();
  const recentTrades: TradeHistory[] = [
    { pnl: -10, closed_at: now - 1_000 },
    { pnl: -10, closed_at: now - 2_000 },
    { pnl: -10, closed_at: now - 3_000 },
  ];
  const rm = new RiskManager(undefined, recentTrades);
  const result = rm.checkAllLevels(decision(), PROFILE, []);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((f) => f.includes('L4 Circuit Breaker')));
});

test('L5 crash protection blocks via the orchestrator when BTC drops hard', () => {
  const now = Date.now();
  const btcHistory = [
    { timestamp: now - 30 * 60_000, price: 100 },
    { timestamp: now - 1_000, price: 90 }, // -10% en moins d'1h
  ];
  const rm = new RiskManager(undefined, [], btcHistory);
  const result = rm.checkAllLevels(decision(), PROFILE, []);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((f) => f.includes('L5 Crash Protection')));
});

test('open positions are threaded into diversification (L6)', () => {
  const rm = new RiskManager();
  const crowdedPositions: OpenPosition[] = Array.from({ length: 10 }, (_, i) => ({
    id: `pos-${i}`,
    symbol: 'BTC/USDT',
    side: 'buy',
    entry_price: 100,
    current_price: 100,
    quantity: 1,
    unrealized_pnl: 0,
    leverage: 1,
    allocation_pct: 5,
    opened_at: Date.now(),
  }));
  const result = rm.checkAllLevels(decision(), PROFILE, crowdedPositions);
  assert.equal(result.passed, false, 'too many concurrent positions must fail L6 diversification');
});

test('L8 total exposure blocks via the orchestrator when the portfolio is already saturated', () => {
  const rm = new RiskManager();
  const openPositions: OpenPosition[] = Array.from({ length: 5 }, (_, i) => ({
    id: `p${i}`, symbol: `ALT${i}/USDT`, side: 'buy', entry_price: 10, current_price: 10,
    quantity: 1, unrealized_pnl: 0, leverage: 1, allocation_pct: 19, opened_at: Date.now(),
  }));
  const result = rm.checkAllLevels(decision({ pair: 'NEW/USDT', position_size_pct: 2 }), PROFILE, openPositions);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((f) => f.includes('L8 Total Exposure')));
});

test('L9 drawdown blocks via the orchestrator once the account is down from its peak', () => {
  const now = Date.now();
  const recentTrades: TradeHistory[] = [
    { pnl: 2000, closed_at: now - 10 * 24 * 3_600_000 }, // peak 12000
    { pnl: -1900, closed_at: now - 1_000 }, // equity 10100, drawdown ~15.8% > 15%
  ];
  const rm = new RiskManager(undefined, recentTrades);
  const result = rm.checkAllLevels(decision(), PROFILE, []);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((f) => f.includes('L9 Drawdown')));
});

test('hold decisions are never blocked by the directional levels (L1/L3/L6/L8)', () => {
  const rm = new RiskManager();
  const result = rm.checkAllLevels(decision({ action: 'hold', position_size_pct: 0 }), PROFILE, []);
  assert.equal(result.passed, true, result.failures.join('; '));
});
