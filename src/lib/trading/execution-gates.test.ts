import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkKillSwitch,
  checkDecisionLatency,
  checkPriceStaleness,
  checkIdempotencyResult,
} from './execution-gates.ts';
import { MAX_DECISION_LATENCY_MS, MAX_PRICE_STALENESS_MS } from '../constants/risk.ts';

// --- Kill-switch : incertitude = aucune exécution ---

test('kill-switch: null settings (unavailable/error) fails closed', () => {
  const result = checkKillSwitch(null);
  assert.equal(result.passed, false);
  assert.match(result.reason, /unavailable/);
});

test('kill-switch: halted=true blocks with the admin reason', () => {
  const result = checkKillSwitch({ trading_halted: true, halted_reason: 'maintenance VPS' });
  assert.equal(result.passed, false);
  assert.match(result.reason, /maintenance VPS/);
});

test('kill-switch: halted=false passes', () => {
  const result = checkKillSwitch({ trading_halted: false, halted_reason: null });
  assert.equal(result.passed, true);
});

// --- Latence décision ---

test('decision latency: fresh decision passes', () => {
  const now = Date.now();
  const result = checkDecisionLatency(now - 100, now);
  assert.equal(result.passed, true);
});

test('decision latency: older than the max threshold is rejected', () => {
  const now = Date.now();
  const result = checkDecisionLatency(now - MAX_DECISION_LATENCY_MS - 1, now);
  assert.equal(result.passed, false);
  assert.match(result.reason, /latency/);
});

test('decision latency: a decision timestamped in the future is rejected (clock skew / tampering)', () => {
  const now = Date.now();
  const result = checkDecisionLatency(now + 5_000, now);
  assert.equal(result.passed, false);
});

// --- Fraîcheur prix ---

test('price staleness: recent candle passes', () => {
  const now = Date.now();
  const result = checkPriceStaleness(now - 1_000, now);
  assert.equal(result.passed, true);
});

test('price staleness: candle older than the max threshold is rejected', () => {
  const now = Date.now();
  const result = checkPriceStaleness(now - MAX_PRICE_STALENESS_MS - 1, now);
  assert.equal(result.passed, false);
  assert.match(result.reason, /stale/);
});

// --- Idempotence ---

test('idempotency: no duplicate detected passes', () => {
  assert.equal(checkIdempotencyResult(false).passed, true);
});

test('idempotency: duplicate or unknown (Redis error) is rejected — fail-closed', () => {
  const result = checkIdempotencyResult(true);
  assert.equal(result.passed, false);
  assert.match(result.reason, /Duplicate/);
});
