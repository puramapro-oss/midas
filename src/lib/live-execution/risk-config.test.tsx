import { describe, expect, it } from 'vitest';
import { resolveProviderRiskLimits } from './risk-config';

describe('provider-specific risk configuration', () => {
  const configured = (prefix: string) => ({
    [`${prefix}MAX_ORDER_NOTIONAL`]: '100', [`${prefix}MAX_EXPOSURE`]: '300',
    [`${prefix}MAX_DAILY_LOSS`]: '25', [`${prefix}MAX_OPEN_POSITIONS`]: '2',
    [`${prefix}MAX_LEVERAGE`]: '1',
    [`${prefix}MAX_DATA_AGE_MS`]: '5000', [`${prefix}MAX_SPREAD_BPS`]: '8',
    [`${prefix}MAX_SLIPPAGE_BPS`]: '10',
  });

  it('keeps Kraken and Vantage limits separate without implicit defaults', () => {
    const environment = { ...configured('MIDAS_KRAKEN_RISK_'), ...configured('MIDAS_VANTAGE_RISK_'),
      MIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL: '50' };
    const kraken = resolveProviderRiskLimits('kraken', environment);
    const vantage = resolveProviderRiskLimits('metaapi', environment);
    expect(kraken.configured && kraken.limits.maxOrderNotional).toBe(100);
    expect(vantage.configured && vantage.limits.maxOrderNotional).toBe(50);
  });

  it('fails closed when any provider limit is absent or invalid', () => {
    const result = resolveProviderRiskLimits('kraken', { ...configured('MIDAS_KRAKEN_RISK_'),
      MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS: '1.5', MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS: '' });
    expect(result).toEqual({ configured: false, missingOrInvalid: [
      'MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS', 'MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS',
    ] });
  });
});
