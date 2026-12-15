import type { ShieldConfig } from '@/types/trading';
import type { CoordinatorDecision } from '@/lib/agents/types';
import type { UserProfile } from './risk-manager.ts';
import type { DrawdownSnapshot } from './drawdown.ts';

export const CONFIG: ShieldConfig = {
  max_daily_loss_pct: 5,
  max_daily_loss_usd: 500,
  max_position_size_pct: 2,
  max_leverage: 10,
  max_concurrent_positions: 5,
  max_total_exposure_pct: 60,
  max_correlation: 0.8,
  min_risk_reward: 1.5,
  min_confidence: 0.5,
  cooldown_after_loss_minutes: 30,
  max_consecutive_losses_before_pause: 3,
  blacklisted_symbols: ['SCAM/USDT'],
  allowed_hours_utc: null,
  manipulation_detection_enabled: true,
  slippage_tolerance_pct: 0.5,
  emergency_stop_enabled: true,
};

export const PROFILE: UserProfile = {
  id: 'user-1',
  plan: 'free',
  daily_loss_limit_usd: 100,
  weekly_loss_limit_usd: 500,
  monthly_loss_limit_usd: 2000,
  max_position_size_pct: 2,
  max_concurrent_positions: 5,
  capital_usd: 10_000,
};

export function decision(overrides: Partial<CoordinatorDecision> = {}): CoordinatorDecision {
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

export function snapshot(overrides: Partial<DrawdownSnapshot> = {}): DrawdownSnapshot {
  return {
    peak_capital_usd: 10_000,
    current_capital_usd: 10_000,
    total_drawdown_pct: 0,
    daily_drawdown_pct: 0,
    weekly_drawdown_pct: 0,
    ...overrides,
  };
}