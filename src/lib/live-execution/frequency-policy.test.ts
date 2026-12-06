import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareFrequencyPolicy } from './frequency-policy';
test('all frequency modes remain drafts under the stricter approved position limit', () => {
  for (const mode of ['prudent', 'balanced', 'dynamic']) {
    const result = prepareFrequencyPolicy({ provider: 'kraken', mode }, 3, 1);
    assert.equal(result.settings.maxOpenPositions, 1); assert.equal(result.activated, false);
    assert.equal(result.financialLimitsChanged, false); assert.equal(result.requiresQualifiedSignal, true);
    assert.equal(result.requiresExecutionPolicyApproval, true);
  }
});
test('custom frequency cannot force trades or reduce qualification/resource floors', () => {
  const settings = { minSignalScore: 0.8, maxOpenPositions: 3, analysisIntervalMs: 900000,
    maxEntriesPerHour: 2, entryCooldownMs: 1800000 };
  const result = prepareFrequencyPolicy({ provider: 'metaapi', mode: 'custom', settings }, 2, 3);
  assert.equal(result.settings.maxOpenPositions, 2);
  for (const override of [{ minSignalScore: 0.69 }, { analysisIntervalMs: 60000 }, { entryCooldownMs: 0 },
    { maxEntriesPerHour: 5 }, { maxOrderNotional: 10000 }, { forceTrades: true }, { minSignalScore: NaN }]) {
    assert.throws(() => prepareFrequencyPolicy({ provider: 'metaapi', mode: 'custom', settings: { ...settings, ...override } }, 2, 3));
  }
});
test('unknown approved limits and unsupported providers fail closed', () => {
  for (const n of [0, NaN, Infinity, -1, 1.5]) assert.throws(() => prepareFrequencyPolicy({ provider: 'kraken', mode: 'dynamic' }, n, 2));
  assert.throws(() => prepareFrequencyPolicy({ provider: 'binance', mode: 'prudent' }, 2, 2));
});
