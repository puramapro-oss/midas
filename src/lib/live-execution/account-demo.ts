import { MetaApiExecutionAdapter } from './adapters';
import { accountBrokerIntent, accountScopeKey, sameAccount } from './account-scope';
import { createMetaApiTradeTransport } from './provider-transports';
import { assertMetaApiOpeningProtection } from './metaapi-protection';
import type { ExecutionAccountScope, LiveExecutionAdapter, LiveExecutionIntent } from './types';

export { demoAccountRejection, type DemoAccountAuthorization } from './account-demo-authorization';

export type AccountMutationGuard = { globalHalt: boolean; accountEmergencyStop: boolean; authorizationValid: boolean; observedAt: number };
export interface AccountDemoAdapter extends LiveExecutionAdapter {
  modifyProtection(intent: LiveExecutionIntent): Promise<{ positionId: string; stopLoss: number; takeProfit: number }>;
}

/** All network paths are constructed from the demo credential. No production fallback. */
export function createIsolatedMetaApiDemoAdapter(options: {
  scope: ExecutionAccountScope; token: string; realAccountId: string; realToken: string;
  expectedLogin: string; expectedServer: string; region: string;
  readGuard(intent: LiveExecutionIntent): Promise<AccountMutationGuard>;
  now?: () => number; maxGuardAgeMs: number; fetchImpl?: typeof fetch;
}): AccountDemoAdapter {
  // Copy the authority/configuration boundary once: callers cannot retarget an
  // already bound adapter by mutating the options object during an await.
  options = Object.freeze({ ...options, scope: Object.freeze({ ...options.scope }) });
  accountScopeKey(options.scope);
  if (options.scope.provider !== 'metaapi' || options.scope.environment !== 'demo' ||
      !options.realAccountId || options.scope.accountId === options.realAccountId ||
      !options.token || !options.realToken || options.token === options.realToken ||
      !options.expectedLogin || !options.expectedServer || !Number.isFinite(options.maxGuardAgeMs) ||
      options.maxGuardAgeMs <= 0 || options.maxGuardAgeMs > 5000) throw new Error('DEMO_CREDENTIAL_ISOLATION_REQUIRED');
  const scope = Object.freeze({ ...options.scope });
  const fetchImpl = options.fetchImpl ?? fetch;
  const clock = options.now ?? Date.now;
  const transport = createMetaApiTradeTransport({ token: options.token, accountId: scope.accountId, region: options.region, fetchImpl });
  const adapter = new MetaApiExecutionAdapter(transport);
  async function read(path: string) {
    const response = await fetchImpl(`https://mt-client-api-v1.${options.region}.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(scope.accountId)}${path}`,
      { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { 'auth-token': options.token, Accept: 'application/json' } });
    if (!response.ok) throw new Error('DEMO_OBSERVATION_UNAVAILABLE');
    return response.json();
  }
  async function guard(intent: LiveExecutionIntent) {
    const state = await options.readGuard(intent);
    const now = clock();
    if (!Number.isFinite(state.observedAt) || state.observedAt > now || now - state.observedAt > options.maxGuardAgeMs ||
        state.globalHalt !== false || state.accountEmergencyStop !== false || state.authorizationValid !== true) throw new Error('ACCOUNT_OR_GLOBAL_STOP_ACTIVE');
    const response = await fetchImpl(`https://mt-client-api-v1.${options.region}.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(scope.accountId)}/account-information`,
      { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { 'auth-token': options.token, Accept: 'application/json' } });
    if (!response.ok) throw new Error('DEMO_IDENTITY_UNAVAILABLE');
    const value = await response.json();
    if (value?.type !== 'ACCOUNT_TRADE_MODE_DEMO' || value.platform !== 'mt5' ||
        !String(value.broker).toLowerCase().includes('vantage') || String(value.login) !== options.expectedLogin ||
        value.server !== options.expectedServer || value.tradeAllowed !== true || value.investorMode !== false) {
      throw new Error('DEMO_IDENTITY_OR_PERMISSION_CHANGED');
    }
    // Identity I/O can outlast the guard freshness or see a stop activated meanwhile.
    const final = await options.readGuard(intent);
    if (final.globalHalt !== false || final.accountEmergencyStop !== false || !Number.isFinite(final.observedAt) ||
        final.authorizationValid !== true || final.observedAt > clock() || clock() - final.observedAt > options.maxGuardAgeMs) throw new Error('ACCOUNT_OR_GLOBAL_STOP_ACTIVE');
  }
  function checked(intent: LiveExecutionIntent) {
    if (!sameAccount(scope, intent.accountScope) || intent.ownerId !== scope.ownerId || intent.provider !== scope.provider) {
      throw new Error('EXECUTION_ACCOUNT_MISMATCH');
    }
    return accountBrokerIntent(intent);
  }
  return {
    accountScope: scope,
    async submit(intent) { const bound = checked(intent); await guard(intent); return adapter.submit(bound); },
    async reconcile(record) { const bound = checked(record.intent); return adapter.reconcile({ ...record, intent: bound }); },
    async cancel(record) { const bound = checked(record.intent); await guard(record.intent); return adapter.cancel({ ...record, intent: bound }); },
    async modifyProtection(intent) {
      checked(intent);
      if (!intent.providerPositionId || !/^[A-Za-z0-9._:-]{1,128}$/.test(intent.providerPositionId)) throw new Error('POSITION_ID_REQUIRED');
      await guard(intent);
      const positions = await read('/positions');
      const position = Array.isArray(positions) ? positions.find(value => String(value.id) === intent.providerPositionId) : undefined;
      if (!position || position.symbol !== intent.symbol || position.volume !== intent.quantity ||
          position.type !== (intent.side === 'buy' ? 'POSITION_TYPE_BUY' : 'POSITION_TYPE_SELL') ||
          !Number.isFinite(position.stopLoss) || position.stopLoss <= 0 ||
          (intent.side === 'buy' ? intent.stopLoss < position.stopLoss : intent.stopLoss > position.stopLoss)) throw new Error('POSITION_PROTECTION_MISMATCH');
      const symbol = encodeURIComponent(intent.symbol);
      const specification = await read(`/symbols/${symbol}/specification`);
      const quote = await read(`/symbols/${symbol}/current-price`);
      const observed = typeof quote.time === 'string' ? Date.parse(quote.time) : NaN;
      if (!Number.isFinite(observed) || observed > clock() || clock() - observed > options.maxGuardAgeMs) throw new Error('MARKET_DATA_STALE');
      assertMetaApiOpeningProtection({ ...intent, type: 'market' },
        { ...specification, stopsLevel: Math.max(specification.stopsLevel, specification.freezeLevel) }, quote);
      await guard(intent);
      const result = await transport.trade({ actionType: 'POSITION_MODIFY', positionId: intent.providerPositionId,
        stopLoss: intent.stopLoss, takeProfit: intent.takeProfit });
      const ack = result as { numericCode?: unknown; stringCode?: unknown; positionId?: unknown };
      if (ack.numericCode !== 10009 || ack.stringCode !== 'TRADE_RETCODE_DONE' || String(ack.positionId) !== intent.providerPositionId) throw new Error('PROTECTION_OUTCOME_UNKNOWN');
      const after = await read('/positions');
      const confirmed = Array.isArray(after) ? after.find(value => String(value.id) === intent.providerPositionId) : undefined;
      if (!confirmed || confirmed.symbol !== intent.symbol || confirmed.volume !== intent.quantity ||
          confirmed.stopLoss !== intent.stopLoss || confirmed.takeProfit !== intent.takeProfit) throw new Error('PROTECTION_OUTCOME_UNKNOWN');
      return { positionId: intent.providerPositionId, stopLoss: intent.stopLoss, takeProfit: intent.takeProfit };
    },
  };
}
