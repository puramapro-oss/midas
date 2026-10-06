import test from 'node:test';
import assert from 'node:assert/strict';
import { RiskManager } from './risk-manager.ts';
import type { UserProfile, OpenPosition, TradeHistory } from './risk-manager.ts';
import type { CoordinatorDecision } from '@/lib/agents/types';

/*
 * RISK MANAGER — aggregation across the 7 Shield levels
 *
 * risk-levels.ts's L1-L7 are already exhaustively unit-tested individually
 * (risk-levels.test.ts). This file only tests the thin orchestration layer
 * on top: does RiskManager.checkAllLevels run every level, collect every
 * failure message (not just the first), and correctly thread its
 * constructor config/history into each level?
 */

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
    ...overrides,
  };
}

test('a fully valid decision with no history passes every level', () => {
  const manager = new RiskManager();
  const result = manager.checkAllLevels(decision(), PROFILE, []);

  assert.equal(result.passed, true);
  assert.deepEqual(result.failures, []);
});

test('every failing level contributes its own message — none is swallowed', () => {
  const manager = new RiskManager();
  // Deliberately break several independent levels at once:
  // L1 (oversized), L2 (zero stop loss), L3 (R/R below minimum).
  const badDecision = decision({ position_size_pct: 50, stop_loss: 0, take_profit: 101 });

  const result = manager.checkAllLevels(badDecision, PROFILE, []);

  assert.equal(result.passed, false);
  assert.ok(result.failures.length >= 3, `expected >= 3 independent failures, got ${result.failures.length}`);
});

test('recent trade history is threaded into the circuit breaker (L4)', () => {
  const now = Date.now();
  const threeLosses: TradeHistory[] = [
    { pnl: -10, closed_at: now - 1_000 },
    { pnl: -10, closed_at: now - 2_000 },
    { pnl: -10, closed_at: now - 3_000 },
  ];
  const manager = new RiskManager(undefined, threeLosses, []);

  const result = manager.checkAllLevels(decision(), PROFILE, []);

  assert.equal(result.passed, false, 'three consecutive recent losses must trip the circuit breaker');
});

test('BTC price history is threaded into crash protection (L5)', () => {
  const now = Date.now();
  const crashHistory = [
    { timestamp: now - 30 * 60_000, price: 100 },
    { timestamp: now - 1_000, price: 84 }, // -16% within the window
  ];
  const manager = new RiskManager(undefined, [], crashHistory);

  const result = manager.checkAllLevels(decision(), PROFILE, []);

  assert.equal(result.passed, false, 'a brief BTC crash must veto new trades via L5');
});

test('a custom shield config override is actually applied, not ignored', () => {
  // min_risk_reward raised to 10 -- the otherwise-valid fixture decision
  // (R/R 2.4) must now fail L3 specifically because of the override.
  const manager = new RiskManager({ min_risk_reward: 10 });
  const result = manager.checkAllLevels(decision(), PROFILE, []);

  assert.equal(result.passed, false);
  assert.ok(result.failures.some((f) => /Risk\/Reward/i.test(f)));
});

test('open positions are threaded into diversification (L6)', () => {
  const manager = new RiskManager();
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

  const result = manager.checkAllLevels(decision(), PROFILE, crowdedPositions);

  assert.equal(result.passed, false, 'too many concurrent positions must fail L6 diversification');
});
