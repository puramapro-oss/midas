import { isLiveProvider, type LiveProvider, type RiskContext } from './types';

export type LiveRiskLimits = RiskContext['limits'];
export type RiskLimitResolution = { configured: true; limits: LiveRiskLimits } |
  { configured: false; missingOrInvalid: string[] };

const fields = {
  maxOrderNotional: 'MAX_ORDER_NOTIONAL',
  maxExposure: 'MAX_EXPOSURE',
  maxDailyLoss: 'MAX_DAILY_LOSS',
  maxOpenPositions: 'MAX_OPEN_POSITIONS',
  maxLeverage: 'MAX_LEVERAGE',
  maxDataAgeMs: 'MAX_DATA_AGE_MS',
  maxSpreadBps: 'MAX_SPREAD_BPS',
  maxSlippageBps: 'MAX_SLIPPAGE_BPS',
} as const;

export function resolveProviderRiskLimits(provider: LiveProvider,
  environment: Readonly<Record<string, string | undefined>>): RiskLimitResolution {
  if (!isLiveProvider(provider)) return { configured: false, missingOrInvalid: ['UNSUPPORTED_LIVE_PROVIDER'] };
  const prefix = provider === 'kraken' ? 'MIDAS_KRAKEN_RISK_' : 'MIDAS_VANTAGE_RISK_';
  const values: Partial<Record<keyof LiveRiskLimits, number>> = {};
  const missingOrInvalid: string[] = [];

  for (const [field, suffix] of Object.entries(fields) as [keyof LiveRiskLimits, string][]) {
    const name = `${prefix}${suffix}`;
    const raw = environment[name]?.trim();
    const value = raw === undefined || raw === '' ? Number.NaN : Number(raw);
    const valid = Number.isFinite(value) && value > 0 &&
      (field !== 'maxOpenPositions' || Number.isSafeInteger(value));
    if (!valid) missingOrInvalid.push(name);
    else values[field] = value;
  }

  if (missingOrInvalid.length) return { configured: false, missingOrInvalid };
  return { configured: true, limits: values as LiveRiskLimits };
}
