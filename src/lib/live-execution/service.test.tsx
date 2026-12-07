import { describe, expect, it, vi } from 'vitest';
import { executeAuthorizedLiveIntent, liveAdmissionRejection, type LiveAdmission } from './service';

const env = { LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED', NIYAMA_LIVE_EXECUTION: 'APPROVED',
  LIVE_TRADING_APPROVAL_REF: 'approval:2026-10-16', MIDAS_LIVE_CONSENT_VERSION: 'v1',
  MIDAS_KRAKEN_RISK_MAX_ORDER_NOTIONAL: '1000', MIDAS_KRAKEN_RISK_MAX_EXPOSURE: '2000',
  MIDAS_KRAKEN_RISK_MAX_DAILY_LOSS: '100', MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS: '3',
  MIDAS_KRAKEN_RISK_MAX_LEVERAGE: '1', MIDAS_KRAKEN_RISK_MAX_DATA_AGE_MS: '30000',
  MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS: '20', MIDAS_KRAKEN_RISK_MAX_SLIPPAGE_BPS: '20' };
const request = { idempotencyKey: '12345678', provider: 'kraken', symbol: 'BTC/USD', side: 'buy', type: 'market',
  quantity: .001, stopLoss: 0, takeProfit: 0, expectedPrice: 50_000, operation: 'close' as const };
const record = { intent: { ...request, ownerId: 'A', credentialOwnerId: 'A' }, state: 'prepared' as const, updatedAt: 1 };
function admission(): LiveAdmission {
  return { ownerId: 'A', credentialOwnerId: 'A', provider: 'kraken', authorizationStatus: 'approved', consentVersion: 'v1',
    subscriptionActive: true, legalAccepted: true, connectionState: 'verified_live', permissions: ['read', 'trade'],
    risk: { now: 1000, marketObservedAt: 1000, referencePrice: 50_000, killSwitch: 'clear', killSwitchObservedAt: 1000,
      tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false, credentialProvider: 'kraken', quantityMultiplier: 1,
      positionSignedQuantity: -0.001, currentExposure: 0, dailyLoss: 0, openPositions: 0, observedSpreadBps: 1, estimatedSlippageBps: 1,
      limits: { maxOrderNotional: 500, maxExposure: 1000, maxDailyLoss: 50, maxOpenPositions: 2, maxLeverage: 1,
        maxDataAgeMs: 30000, maxSpreadBps: 10, maxSlippageBps: 10 } },
    ledger: { prepare: vi.fn().mockResolvedValue({ inserted: true, record }),
      mark: vi.fn().mockImplementation(async (_key, state, receipt) => ({ ...record, state, receipt })) },
    adapter: { submit: vi.fn().mockResolvedValue({ providerOrderId: 'K1', clientOrderId: '12345678', status: 'filled',
      filledQuantity: .001, averagePrice: 50_000, fees: 1, observedAt: 1000 }), reconcile: vi.fn() },
  };
}

describe('authorized live execution boundary', () => {
  it('allows the explicitly configured personal owner without a SaaS subscription', () => {
    const value = { ...admission(), credentialSource: 'system' as const, subscriptionActive: false };
    expect(liveAdmissionRejection(value, 'A', 'kraken', { ...env, MIDAS_PERSONAL_OWNER_ID: 'A' })).toBeNull();
  });
  it.each([undefined, '', 'B'])('denies personal credentials without the exact configured owner (%s)', owner => {
    const value = { ...admission(), credentialSource: 'system' as const };
    expect(liveAdmissionRejection(value, 'A', 'kraken', { ...env, MIDAS_PERSONAL_OWNER_ID: owner }))
      .toBe('SYSTEM_OWNER_MISMATCH');
  });
  it('still requires a subscription for a user connection, including the personal owner', () => {
    const value = { ...admission(), credentialSource: 'user' as const, subscriptionActive: false };
    expect(liveAdmissionRejection(value, 'A', 'kraken', { ...env, MIDAS_PERSONAL_OWNER_ID: 'A' }))
      .toBe('ACTIVE_SUBSCRIPTION_REQUIRED');
  });
  it('keeps financial consent and legal checks for the personal owner', () => {
    const value = { ...admission(), credentialSource: 'system' as const, subscriptionActive: false };
    const personal = { ...env, MIDAS_PERSONAL_OWNER_ID: 'A' };
    expect(liveAdmissionRejection({ ...value, authorizationStatus: 'pending' }, 'A', 'kraken', personal))
      .toBe('USER_LIVE_CONSENT_NOT_APPROVED');
    expect(liveAdmissionRejection({ ...value, legalAccepted: false }, 'A', 'kraken', personal))
      .toBe('LEGAL_ACCEPTANCE_REQUIRED');
  });
  it('does not load credentials or providers while global authority is disabled', async () => {
    const loadAdmission = vi.fn();
    await expect(executeAuthorizedLiveIntent({ ownerId: 'A', request, environment: { ...env, LIVE_TRADING_ENABLED: 'false' },
      dependencies: { loadAdmission } })).resolves.toMatchObject({ state: 'rejected', reason: 'LIVE_TRADING_DISABLED' });
    expect(loadAdmission).not.toHaveBeenCalled();
  });
  it('refuses MetaApi before admission, credentials, or provider access', async () => {
    const loadAdmission = vi.fn();
    const meta = { ...request, provider: 'metaapi', symbol: 'EURUSD', operation: 'close' as const, providerPositionId: 'position-1' };
    await expect(executeAuthorizedLiveIntent({ ownerId: 'A', request: meta, environment: env,
      dependencies: { loadAdmission } })).resolves.toMatchObject({ state: 'rejected', reason: 'METAAPI_OPERATIONAL_PATH_RETIRED' });
    expect(loadAdmission).not.toHaveBeenCalled();
  });
  it('rejects Kraken opens before credentials, ledger, or provider access when atomic protection is unavailable', async () => {
    const loadAdmission = vi.fn();
    const open = { ...request, operation: 'open' as const, stopLoss: 49_000, takeProfit: 52_000 };
    await expect(executeAuthorizedLiveIntent({ ownerId: 'A', request: open, environment: env,
      dependencies: { loadAdmission } })).resolves.toMatchObject({ state: 'rejected',
      reason: 'KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE' });
    expect(loadAdmission).not.toHaveBeenCalled();
  });
  it('executes only after owner, consent, subscription, legal, connection and permission checks', async () => {
    const value = admission();
    await expect(executeAuthorizedLiveIntent({ ownerId: 'A', request, environment: env,
      dependencies: { loadAdmission: async () => value } })).resolves.toMatchObject({ state: 'confirmed' });
  });
  for (const [name, mutate, reason] of [
    ['owner', (a: LiveAdmission) => { a.credentialOwnerId = 'B'; }, 'OWNER_ISOLATION_FAILED'],
    ['consent', (a: LiveAdmission) => { a.authorizationStatus = 'pending'; }, 'USER_LIVE_CONSENT_NOT_APPROVED'],
    ['subscription', (a: LiveAdmission) => { a.subscriptionActive = false; }, 'ACTIVE_SUBSCRIPTION_REQUIRED'],
    ['legal', (a: LiveAdmission) => { a.legalAccepted = false; }, 'LEGAL_ACCEPTANCE_REQUIRED'],
    ['connection', (a: LiveAdmission) => { a.connectionState = 'verified_read_only'; }, 'LIVE_CONNECTION_NOT_VERIFIED'],
    ['withdraw', (a: LiveAdmission) => { a.permissions.push('withdraw'); }, 'UNSAFE_PROVIDER_PERMISSIONS'],
  ] as const) it(`rejects ${name} before provider submission`, async () => {
    const value = admission(); mutate(value);
    const result = await executeAuthorizedLiveIntent({ ownerId: 'A', request, environment: env,
      dependencies: { loadAdmission: async () => value } });
    expect(result).toMatchObject({ state: 'rejected', reason });
    expect(value.adapter.submit).not.toHaveBeenCalled();
  });
});
