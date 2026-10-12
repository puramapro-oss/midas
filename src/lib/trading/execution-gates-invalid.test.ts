import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDecisionLatency, checkPriceStaleness, checkKillSwitch } from './execution-gates.ts';
import { MAX_DECISION_LATENCY_MS, MAX_PRICE_STALENESS_MS } from '../constants/risk.ts';

const now = 1_800_000_000_000;
const invalid = [NaN, Infinity, -Infinity, undefined, null, '1800000000000', 0, -1];

test('decision time and clock must both be finite positive millisecond timestamps', () => {
  for (const value of invalid) {
    assert.equal(checkDecisionLatency(value as number, now).passed, false, `decision ${String(value)}`);
    assert.equal(checkDecisionLatency(now, value as number).passed, false, `clock ${String(value)}`);
  }
});

test('price time and clock must both be finite positive millisecond timestamps', () => {
  for (const value of invalid) {
    assert.equal(checkPriceStaleness(value as number, now).passed, false, `price ${String(value)}`);
    assert.equal(checkPriceStaleness(now, value as number).passed, false, `clock ${String(value)}`);
  }
});

test('future market observations cannot certify freshness', () => {
  assert.equal(checkPriceStaleness(now + 1, now).passed, false);
});

test('existing age thresholds stay inclusive without enlarging the freshness window', () => {
  assert.equal(checkDecisionLatency(now - MAX_DECISION_LATENCY_MS, now).passed, true);
  assert.equal(checkDecisionLatency(now - MAX_DECISION_LATENCY_MS - 1, now).passed, false);
  assert.equal(checkPriceStaleness(now - MAX_PRICE_STALENESS_MS, now).passed, true);
  assert.equal(checkPriceStaleness(now - MAX_PRICE_STALENESS_MS - 1, now).passed, false);
});

test('kill-switch requires an explicit boolean false, not missing or malformed state', () => {
  for (const value of [undefined, null, 0, '', 'false']) {
    assert.equal(checkKillSwitch({ trading_halted: value, halted_reason: null } as never).passed, false);
  }
});
