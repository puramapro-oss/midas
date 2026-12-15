import test from 'node:test';
import assert from 'node:assert/strict';
import {
  level1PositionSizing,
  level2ValidateStopLoss,
  level3TrailingStopReady,
  level4CheckCircuitBreaker,
  level5CheckCrashProtection,
  level6CheckDiversification,
  level7CheckUserLimits,
  level8CheckTotalExposure,
  level9CheckDrawdown,
} from './risk-levels.ts';
import type { OpenPosition, TradeHistory } from './risk-manager.ts';
import { CONFIG, PROFILE, decision, snapshot } from './risk-levels.test-fixtures.ts';

// --- L4 Circuit Breaker ---

test('L4 pauses trading after N consecutive losses inside the cooldown', () => {
  const now = Date.now();
  const recent: TradeHistory[] = [
    { pnl: -10, closed_at: now - 60_000 },
    { pnl: -10, closed_at: now - 120_000 },
    { pnl: -10, closed_at: now - 180_000 },
  ];
  const result = level4CheckCircuitBreaker(recent, CONFIG);
  assert.equal(result.passed, false);
  assert.match(result.message, /Circuit Breaker/);
});

test('L4 lets trading resume once the cooldown has elapsed', () => {
  const now = Date.now();
  const old: TradeHistory[] = [
    { pnl: -10, closed_at: now - 31 * 60_000 },
    { pnl: -10, closed_at: now - 32 * 60_000 },
    { pnl: -10, closed_at: now - 33 * 60_000 },
  ];
  assert.equal(level4CheckCircuitBreaker(old, CONFIG).passed, true);
});

test('L4 ignores a streak broken by a win', () => {
  const now = Date.now();
  const mixed: TradeHistory[] = [
    { pnl: -10, closed_at: now - 60_000 },
    { pnl: +10, closed_at: now - 120_000 },
    { pnl: -10, closed_at: now - 180_000 },
  ];
  assert.equal(level4CheckCircuitBreaker(mixed, CONFIG).passed, true);
});

// --- L5 Crash Protection ---

test('L5 triggers the emergency stop on a -5% BTC move within one hour', () => {
  const now = Date.now();
  const history = [
    { timestamp: now - 61 * 60_000, price: 100 },
    { timestamp: now - 59 * 60_000, price: 100 },
    { timestamp: now - 1_000, price: 94 },
  ];
  const result = level5CheckCrashProtection(history, CONFIG);
  assert.equal(result.passed, false);
  assert.match(result.message, /Crash Protection/);
});

test('L5 stays quiet on a moderate dip and when data is missing', () => {
  const now = Date.now();
  const moderate = [
    { timestamp: now - 30 * 60_000, price: 100 },
    { timestamp: now - 1_000, price: 97 },
  ];
  assert.equal(level5CheckCrashProtection(moderate, CONFIG).passed, true);
  assert.equal(level5CheckCrashProtection([], CONFIG).passed, true);
});

test('L5 can be disabled by configuration', () => {
  const now = Date.now();
  const crash = [
    { timestamp: now - 30 * 60_000, price: 100 },
    { timestamp: now - 1_000, price: 80 },
  ];
  assert.equal(level5CheckCrashProtection(crash, { ...CONFIG, emergency_stop_enabled: false }).passed, true);
});

// --- L6 Diversification ---

test('L6 caps concurrent positions at the stricter of config and profile', () => {
  const positions: OpenPosition[] = Array.from({ length: 5 }, (_, i) => ({
    id: `p${i}`, symbol: `ALT${i}/USDT`, side: 'buy', entry_price: 10, current_price: 10,
    quantity: 1, quote_amount: 10, stop_loss: 9, fees: 0.01, unrealized_pnl: 0, leverage: 1, allocation_pct: 1, opened_at: Date.now(),
  }));
  const result = level6CheckDiversification(decision(), positions, PROFILE, CONFIG);
  assert.equal(result.passed, false);
  assert.match(result.message, /Diversification/);
});

test('L6 caps exposure per token at 20 percent', () => {
  const positions: OpenPosition[] = [
    { id: 'p1', symbol: 'BTC/USDT', side: 'buy', entry_price: 100, current_price: 100,
      quantity: 1, quote_amount: 100, stop_loss: 95, fees: 0.1, unrealized_pnl: 0, leverage: 1, allocation_pct: 19, opened_at: Date.now() },
  ];
  const result = level6CheckDiversification(decision({ position_size_pct: 2 }), positions, PROFILE, CONFIG);
  assert.equal(result.passed, false);
  assert.match(result.message, /exposure/);
});

test('L6 rejects blacklisted symbols unconditionally', () => {
  const result = level6CheckDiversification(decision({ pair: 'SCAM/USDT' }), [], PROFILE, CONFIG);
  assert.equal(result.passed, false);
  assert.match(result.message, /blacklisted/);
});

// --- L7 User Limits ---

test('L7 blocks trading once the daily loss limit is reached', () => {
  const now = Date.now();
  const recent: TradeHistory[] = [{ pnl: -100, closed_at: now - 3_600_000 }];
  const result = level7CheckUserLimits(decision(), PROFILE, recent, CONFIG);
  assert.equal(result.passed, false);
  assert.match(result.message, /Daily loss/);
});

test('L7 enforces weekly and monthly loss limits independently', () => {
  const now = Date.now();
  const weekly: TradeHistory[] = [{ pnl: -500, closed_at: now - 3 * 24 * 3_600_000 }];
  assert.match(level7CheckUserLimits(decision(), PROFILE, weekly, CONFIG).message, /Weekly loss/);
  const monthly: TradeHistory[] = [{ pnl: -2000, closed_at: now - 20 * 24 * 3_600_000 }];
  assert.match(level7CheckUserLimits(decision(), PROFILE, monthly, CONFIG).message, /Monthly loss/);
});

test('L7 rejects a decision below the minimum confidence', () => {
  const result = level7CheckUserLimits(decision({ confidence: 0.3 }), PROFILE, [], CONFIG);
  assert.equal(result.passed, false);
  assert.match(result.message, /Confidence/);
});

test('L7 ignores losses older than the monthly window', () => {
  const now = Date.now();
  const ancient: TradeHistory[] = [{ pnl: -5000, closed_at: now - 40 * 24 * 3_600_000 }];
  assert.equal(level7CheckUserLimits(decision(), PROFILE, ancient, CONFIG).passed, true);
});

// --- Property: a valid decision passes all seven levels ---

test('a fully valid decision passes every level', () => {
  const now = Date.now();
  const btc = [
    { timestamp: now - 30 * 60_000, price: 100 },
    { timestamp: now - 1_000, price: 101 },
  ];
  const checks = [
    level1PositionSizing(decision(), PROFILE, CONFIG),
    level2ValidateStopLoss(decision()),
    level3TrailingStopReady(decision(), CONFIG),
    level4CheckCircuitBreaker([{ pnl: +5, closed_at: now }], CONFIG),
    level5CheckCrashProtection(btc, CONFIG),
    level6CheckDiversification(decision(), [], PROFILE, CONFIG),
    level7CheckUserLimits(decision(), PROFILE, [], CONFIG),
    level8CheckTotalExposure(decision(), [], CONFIG),
    level9CheckDrawdown(snapshot()),
  ];
  for (const check of checks) {
    assert.equal(check.passed, true, check.message);
  }
});

// --- L8 Total Exposure ---

test('L8 passes when no existing exposure and within config cap', () => {
  const result = level8CheckTotalExposure(decision({ position_size_pct: 10 }), [], CONFIG);
  assert.equal(result.passed, true, result.message);
});

test('L8 blocks a new position once total portfolio exposure exceeds the cap', () => {
  // 5 positions a 19% sur 5 tokens differents = 95% deja ouvert : le trou
  // que L6 (par-symbole) ne voyait pas.
  const positions: OpenPosition[] = Array.from({ length: 5 }, (_, i) => ({
    id: `p${i}`, symbol: `ALT${i}/USDT`, side: 'buy', entry_price: 10, current_price: 10,
    quantity: 1, unrealized_pnl: 0, leverage: 1, allocation_pct: 19, opened_at: Date.now(),
  }));
  const result = level8CheckTotalExposure(decision({ pair: 'NEW/USDT', position_size_pct: 2 }), positions, CONFIG);
  assert.equal(result.passed, false);
  assert.match(result.message, /L8 Total Exposure/);
});

test('L8 ignores hold decisions', () => {
  const result = level8CheckTotalExposure(decision({ action: 'hold' }), [], { ...CONFIG, max_total_exposure_pct: 0 });
  assert.equal(result.passed, true);
});

// --- L9 Drawdown ---

test('L9 blocks once total drawdown reaches the platform limit', () => {
  const result = level9CheckDrawdown(snapshot({ total_drawdown_pct: 15 }));
  assert.equal(result.passed, false);
  assert.match(result.message, /Total drawdown/);
});

test('L9 blocks once daily drawdown reaches the platform limit', () => {
  const result = level9CheckDrawdown(snapshot({ daily_drawdown_pct: 3 }));
  assert.equal(result.passed, false);
  assert.match(result.message, /Daily drawdown/);
});

test('L9 blocks once weekly drawdown reaches the platform limit', () => {
  const result = level9CheckDrawdown(snapshot({ weekly_drawdown_pct: 7 }));
  assert.equal(result.passed, false);
  assert.match(result.message, /Weekly drawdown/);
});

test('L9 passes when equity is at or above its peak', () => {
  const result = level9CheckDrawdown(snapshot());
  assert.equal(result.passed, true);
});