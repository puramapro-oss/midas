import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { editableRiskSettingsSchema, providerRiskCeilings, validateAgainstCeilings } from './risk-settings';

const values = { maxOrderNotional: 100, maxExposure: 500, maxDailyLoss: 50, maxOpenPositions: 3,
  maxLeverage: 1, maxDataAgeMs: 5000, maxSpreadBps: 10, maxSlippageBps: 10, emergencyStop: true };
const environment = { MIDAS_KRAKEN_RISK_MAX_ORDER_NOTIONAL: '100', MIDAS_KRAKEN_RISK_MAX_EXPOSURE: '500',
  MIDAS_KRAKEN_RISK_MAX_DAILY_LOSS: '50', MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS: '3',
  MIDAS_KRAKEN_RISK_MAX_LEVERAGE: '1', MIDAS_KRAKEN_RISK_MAX_DATA_AGE_MS: '5000',
  MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS: '10', MIDAS_KRAKEN_RISK_MAX_SLIPPAGE_BPS: '10' };

describe('per-owner provider risk settings contract', () => {
  it('requires explicit positive values and keeps emergency stop explicit', () => {
    assert.equal(editableRiskSettingsSchema.safeParse(values).success, true);
    assert.equal(editableRiskSettingsSchema.safeParse({ ...values, maxDailyLoss: 0 }).success, false);
    assert.equal(editableRiskSettingsSchema.safeParse({ ...values, emergencyStop: undefined }).success, false);
  });

  it('rejects an order amount above total exposure', () => {
    const result = editableRiskSettingsSchema.safeParse({ ...values, maxOrderNotional: 501 });
    assert.equal(result.success, false);
  });

  it('has no implicit provider defaults and reports every exceeded hard ceiling', () => {
    assert.deepEqual(providerRiskCeilings('metaapi', environment), { configured: false });
    const kraken = providerRiskCeilings('kraken', environment);
    assert.equal(kraken.configured, true);
    if (!kraken.configured) return;
    assert.deepEqual(validateAgainstCeilings({ ...values, maxLeverage: 2, maxSpreadBps: 11 }, kraken.ceilings),
      ['maxLeverage', 'maxSpreadBps']);
  });
});
