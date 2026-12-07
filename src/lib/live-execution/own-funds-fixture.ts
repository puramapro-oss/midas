import type { LiveExecutionIntent, LiveExecutionLedger, RiskContext } from './types.ts';
import { provenCashOwnFunds } from './reference-capital-gate.ts';

export const NOW = 10_000;
export const allowed = {
  LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED', NIYAMA_LIVE_EXECUTION: 'APPROVED',
  LIVE_TRADING_APPROVAL_REF: 'approval:test:0001', MIDAS_KRAKEN_RISK_MAX_ORDER_NOTIONAL: '1000',
  MIDAS_KRAKEN_RISK_MAX_EXPOSURE: '2000', MIDAS_KRAKEN_RISK_MAX_DAILY_LOSS: '200',
  MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS: '3', MIDAS_KRAKEN_RISK_MAX_LEVERAGE: '1',
  MIDAS_KRAKEN_RISK_MAX_DATA_AGE_MS: '1000', MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS: '10',
  MIDAS_KRAKEN_RISK_MAX_SLIPPAGE_BPS: '10',
};

export function intent(patch: Partial<LiveExecutionIntent> = {}): LiveExecutionIntent {
  return {
    idempotencyKey: 'intent-00000001', ownerId: 'owner-a', credentialOwnerId: 'owner-a', provider: 'kraken',
    symbol: 'BTC/USD', side: 'buy', type: 'limit', quantity: 0.01, limitPrice: 50_000, stopLoss: 49_000,
    takeProfit: 52_000, expectedPrice: 50_000, ...patch,
  };
}

export function risk(patch: Partial<RiskContext> = {}): RiskContext {
  return {
    now: NOW, marketObservedAt: NOW - 100, referencePrice: 50_000, killSwitch: 'clear', killSwitchObservedAt: NOW - 100,
    tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false, credentialProvider: 'kraken',
    quantityMultiplier: 1, positionSignedQuantity: 0, currentExposure: 0, dailyLoss: 0, openPositions: 0,
    observedSpreadBps: 4, estimatedSlippageBps: 5,
    limits: {
      maxOrderNotional: 1_000, maxExposure: 2_000, maxDailyLoss: 200, maxOpenPositions: 3, maxLeverage: 1,
      maxDataAgeMs: 1_000, maxSpreadBps: 10, maxSlippageBps: 10,
    },
    ownFunds: provenCashOwnFunds(NOW, '100000', '0'),
    siblingBooks: [],
    ...patch,
  };
}

export function probe() {
  const calls = { prepare: 0, submit: 0, mark: 0 };
  const ledger: LiveExecutionLedger = {
    prepare: async () => {
      calls.prepare += 1;
      return { inserted: false, record: { intent: intent(), state: 'confirmed', updatedAt: NOW } };
    },
    mark: async () => { calls.mark += 1; throw new Error('MARK_REACHED'); },
  };
  const adapter = {
    submit: async () => { calls.submit += 1; throw new Error('SUBMIT_REACHED'); },
    reconcile: async () => { throw new Error('RECONCILE_REACHED'); },
  };
  return { calls, ledger, adapter };
}
