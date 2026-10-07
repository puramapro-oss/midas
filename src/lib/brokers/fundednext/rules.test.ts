import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePreTrade, assertPreTrade, FUNDEDNEXT_PROGRAM_RULES } from './rules.ts';
import { PropFirmRuleViolationError } from '../errors.ts';

test('a healthy account is allowed to trade in every program phase', () => {
  for (const phase of Object.keys(FUNDEDNEXT_PROGRAM_RULES) as Array<keyof typeof FUNDEDNEXT_PROGRAM_RULES>) {
    const result = evaluatePreTrade(phase, { startOfDayEquity: 100_000, initialBalance: 100_000, currentEquity: 100_000, tradingDaysCompleted: 0 });
    assert.equal(result.allowed, true, `phase ${phase} should allow a flat account`);
  }
});

test('daily loss exactly at the limit is still allowed (strict > comparison)', () => {
  const result = evaluatePreTrade('evaluation', { startOfDayEquity: 100_000, initialBalance: 100_000, currentEquity: 95_000, tradingDaysCompleted: 0 });
  assert.equal(result.allowed, true);
});

test('daily loss just past the limit is blocked with the correct rule name', () => {
  const result = evaluatePreTrade('evaluation', { startOfDayEquity: 100_000, initialBalance: 100_000, currentEquity: 94_999, tradingDaysCompleted: 0 });
  assert.equal(result.allowed, false);
  assert.equal(result.rule, 'maxDailyLossPct');
});

test('total drawdown past the limit is blocked even with a fine daily loss', () => {
  const result = evaluatePreTrade('verification', { startOfDayEquity: 89_500, initialBalance: 100_000, currentEquity: 89_000, tradingDaysCompleted: 2 });
  assert.equal(result.allowed, false);
  assert.equal(result.rule, 'maxTotalDrawdownPct');
});

test('assertPreTrade throws PropFirmRuleViolationError with the breached rule and a human-readable reason', () => {
  try {
    assertPreTrade('evaluation', { startOfDayEquity: 100_000, initialBalance: 100_000, currentEquity: 90_000, tradingDaysCompleted: 0 });
    assert.fail('expected PropFirmRuleViolationError');
  } catch (error) {
    assert.ok(error instanceof PropFirmRuleViolationError);
    assert.equal(error.rule, 'maxDailyLossPct');
    assert.match(error.message, /limite 5%/);
  }
});

test('assertPreTrade does not throw for a compliant account', () => {
  assert.doesNotThrow(() => assertPreTrade('funded', { startOfDayEquity: 100_000, initialBalance: 100_000, currentEquity: 99_000, tradingDaysCompleted: 0 }));
});
