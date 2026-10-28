import { createJsonReader, retryAfterMs } from '../data/read-transport';
import { accountScopeKey, sameAccount } from './account-scope';
import { isMetaApiBrokerSymbol } from './metaapi-symbol';
import { assertMetaApiOpeningProtection, type MetaApiProtectionSpecification } from './metaapi-protection';
import { assertMinimumAccountMargin, configuredAccountMoney, unknownProviderMoney } from './provider-money';
import { createMetaApiTradeTransport } from './provider-transports';
import type { ExecutionAccountScope, LiveExecutionIntent, RiskContext } from './types';

export type DemoMarketContext = { intent: LiveExecutionIntent; purpose: 'execute' | 'modifyProtection' };
export type DemoMarketObservation = Pick<RiskContext, 'marketObservedAt' | 'tradingPermission' |
  'withdrawalsEnabled' | 'quantityMultiplier' | 'observedSpreadBps' | 'estimatedSlippageBps'> & { referencePrice: number };
export type DemoMarketOptions = {
  scope: ExecutionAccountScope; token: string; realToken: string; realAccountId: string;
  expectedLogin: string; expectedServer: string; region: string;
  symbols: readonly string[]; maxAgeMs: number; maxSpreadBps: number; maxSlippageBps: number;
  minimumFreeMarginAfterOrder: number; minReadIntervalMs: number; fetchImpl?: typeof fetch;
};

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('DEMO_MARKET_RESPONSE_INVALID');
  return value as Record<string, unknown>;
}
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Server-only, credential-scoped observations. No scheduler, secret discovery,
 * persistent subscription, order endpoint, stale cache, or real-account fallback.
 * POST is restricted to the existing non-executing margin calculator. */
export function createMetaApiDemoMarketReader(input: DemoMarketOptions) {
  const options = Object.freeze({ ...input, scope: Object.freeze({ ...input.scope }), symbols: Object.freeze([...input.symbols]) });
  const scope = options.scope;
  accountScopeKey(scope);
  if (scope.provider !== 'metaapi' || scope.environment !== 'demo' || !options.realAccountId ||
      scope.accountId === options.realAccountId || !options.token.trim() || !options.realToken.trim() ||
      options.token === options.realToken || !options.expectedLogin || !options.expectedServer ||
      !/^[a-z0-9-]{2,32}$/.test(options.region) || options.symbols.length < 1 || options.symbols.length > 16 ||
      new Set(options.symbols).size !== options.symbols.length || !options.symbols.every(isMetaApiBrokerSymbol) ||
      ![options.maxAgeMs, options.maxSpreadBps, options.maxSlippageBps, options.minReadIntervalMs].every(positive) ||
      options.maxAgeMs > 5000 || options.minReadIntervalMs < 1000 ||
      typeof options.minimumFreeMarginAfterOrder !== 'number' || !Number.isFinite(options.minimumFreeMarginAfterOrder) ||
      options.minimumFreeMarginAfterOrder < 0) throw new Error('DEMO_MARKET_CONFIGURATION_INVALID');
  const base = `https://mt-client-api-v1.${options.region}.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(scope.accountId)}`;
  const fetchImpl = options.fetchImpl ?? fetch;
  let cooldownUntil = 0;
  // Shared across all symbols and both GET / calculate-margin. No automatic retry.
  const boundedFetch: typeof fetch = async (url, init) => {
    if (Date.now() < cooldownUntil) throw new Error('DEMO_PROVIDER_COOLDOWN');
    const target = String(url);
    const method = init?.method ?? 'GET';
    const permitted = method === 'POST' ? target === `${base}/calculate-margin` : method === 'GET' &&
      (target === `${base}/account-information` || options.symbols.some(symbol =>
        target === `${base}/symbols/${encodeURIComponent(symbol)}/specification` ||
        target === `${base}/symbols/${encodeURIComponent(symbol)}/current-price`));
    if (!permitted) throw new Error('DEMO_READ_PATH_DENIED');
    const response = await fetchImpl(url, init);
    const delay = retryAfterMs(response.headers.get('retry-after'));
    if (response.status === 429 || response.status === 418 || delay !== undefined) {
      cooldownUntil = Math.max(cooldownUntil, Date.now() + (delay ?? 60000));
    }
    return response;
  };
  const readJSON = createJsonReader(boundedFetch, 4);
  const margin = createMetaApiTradeTransport({ token: options.token, accountId: scope.accountId,
    region: options.region, fetchImpl: boundedFetch, timeoutMs: 4000 }).calculateMargin;
  let nextReadAt = 0;
  let pending: { key: string; work: Promise<DemoMarketObservation> } | undefined;
  async function read(path: string) {
    const result = await readJSON(`${base}${path}`, { maxAttempts: 1, timeoutMs: 4000,
      headers: { 'auth-token': options.token, Accept: 'application/json' } });
    if (result.state !== 'confirmed') throw new Error(result.retry_after_ms !== undefined ? 'DEMO_PROVIDER_COOLDOWN' :
      result.status === 404 ? 'DEMO_SYMBOL_UNAVAILABLE' : 'DEMO_OBSERVATION_UNAVAILABLE');
    return record(result.body);
  }
  async function observe(symbol: string, context: DemoMarketContext): Promise<DemoMarketObservation> {
    const account = await read('/account-information');
    if (account.type !== 'ACCOUNT_TRADE_MODE_DEMO' || account.platform !== 'mt5' ||
        typeof account.broker !== 'string' || !account.broker.toLowerCase().includes('vantage') ||
        String(account.login) !== options.expectedLogin || account.server !== options.expectedServer ||
        account.tradeAllowed !== true || account.investorMode !== false || account.currency !== 'USD') {
      throw new Error('DEMO_IDENTITY_OR_PERMISSION_CHANGED');
    }
    const spec = await read(`/symbols/${encodeURIComponent(symbol)}/specification`);
    if (spec.symbol !== symbol || spec.profitCurrency !== 'USD' || !positive(spec.contractSize) ||
        !positive(spec.minVolume) || !positive(spec.maxVolume) || !positive(spec.volumeStep) ||
        spec.minVolume > spec.maxVolume || !Array.isArray(spec.allowedOrderTypes) ||
        spec.allowedOrderTypes.length > 32 || !spec.allowedOrderTypes.every(value => typeof value === 'string')) {
      throw new Error('DEMO_CONTRACT_UNSUPPORTED');
    }
    const intent = context.intent;
    const steps = intent.quantity / spec.volumeStep;
    if (!positive(intent.quantity) || intent.quantity < spec.minVolume || intent.quantity > spec.maxVolume ||
        !Number.isSafeInteger(Math.round(steps)) || Math.abs(steps - Math.round(steps)) > 1e-7) {
      throw new Error('DEMO_VOLUME_INVALID');
    }
    const quote = await read(`/symbols/${encodeURIComponent(symbol)}/current-price`);
    const observed = typeof quote.time === 'string' ? Date.parse(quote.time) : NaN;
    function fresh() {
      if (!Number.isFinite(observed) || observed < 0 || observed > Date.now() || Date.now() - observed > options.maxAgeMs) {
        throw new Error('MARKET_DATA_STALE');
      }
    }
    fresh();
    if (quote.symbol !== symbol || !positive(quote.bid) || !positive(quote.ask) || quote.ask < quote.bid || !positive(intent.expectedPrice)) {
      throw new Error('DEMO_QUOTE_INVALID');
    }
    const spread = (quote.ask - quote.bid) / ((quote.ask + quote.bid) / 2) * 10000;
    const price = intent.side === 'buy' ? quote.ask : quote.bid;
    const slippage = Math.abs(price - intent.expectedPrice) / intent.expectedPrice * 10000;
    if (!Number.isFinite(spread) || !Number.isFinite(slippage) || spread > options.maxSpreadBps || slippage > options.maxSlippageBps) {
      throw new Error('DEMO_SPREAD_OR_SLIPPAGE_EXCEEDED');
    }
    // The existing validator rejects unsupported non-linear valuations, missing
    // native SL/TP, trade modes, tick misalignment and stop distances.
    if (intent.operation !== 'close') assertMetaApiOpeningProtection(intent,
      spec as unknown as MetaApiProtectionSpecification, { bid: quote.bid, ask: quote.ask });
    else if (!['SYMBOL_CALC_MODE_FOREX', 'SYMBOL_CALC_MODE_FOREX_NO_LEVERAGE', 'SYMBOL_CALC_MODE_CFD',
      'SYMBOL_CALC_MODE_CFDINDEX', 'SYMBOL_CALC_MODE_CFDLEVERAGE', 'SYMBOL_CALC_MODE_EXCH_STOCKS'].includes(String(spec.priceCalculationMode))) {
      throw new Error('DEMO_CONTRACT_UNSUPPORTED');
    }
    if (context.purpose === 'execute' && intent.operation !== 'close') {
      let required: number;
      try {
        required = await margin({ symbol, type: intent.side === 'buy' ? 'ORDER_TYPE_BUY' : 'ORDER_TYPE_SELL',
          volume: intent.quantity, openPrice: intent.type === 'limit' ? intent.limitPrice! : price });
      } catch {
        throw new Error(Date.now() < cooldownUntil ? 'DEMO_PROVIDER_COOLDOWN' : 'DEMO_MARGIN_UNAVAILABLE');
      }
      fresh(); // Unit validation must not turn an expired quote into PASS.
      if (!positive(account.freeMargin)) throw new Error('DEMO_MARGIN_INSUFFICIENT');
      assertMinimumAccountMargin({
        freeMargin: unknownProviderMoney(account.freeMargin, 'accountInformation.freeMargin'),
        requiredMargin: unknownProviderMoney(required, 'calculateMargin.margin'),
        minimumRemaining: configuredAccountMoney(options.minimumFreeMarginAfterOrder, String(account.currency)),
        accountCurrency: String(account.currency),
      });
    }
    fresh();
    return { marketObservedAt: observed, tradingPermission: 'enabled', withdrawalsEnabled: false,
      quantityMultiplier: spec.contractSize, observedSpreadBps: spread, estimatedSlippageBps: slippage,
      referencePrice: quote.ask };
  }
  return async function readMarket(symbol: string, requestedScope: ExecutionAccountScope, value: DemoMarketContext) {
    const context = structuredClone(value);
    if (!sameAccount(scope, requestedScope) || !sameAccount(scope, context.intent.accountScope) ||
        context.intent.ownerId !== scope.ownerId || context.intent.credentialOwnerId !== scope.ownerId ||
        context.intent.provider !== 'metaapi' || context.intent.symbol !== symbol || !options.symbols.includes(symbol) ||
        !['execute', 'modifyProtection'].includes(context.purpose)) throw new Error('EXECUTION_ACCOUNT_MISMATCH');
    const key = JSON.stringify([symbol, context]);
    if (pending) {
      if (pending.key !== key) throw new Error('DEMO_READ_CAPACITY');
      return structuredClone(await pending.work);
    }
    if (Date.now() < cooldownUntil) throw new Error('DEMO_PROVIDER_COOLDOWN');
    if (Date.now() < nextReadAt) throw new Error('DEMO_READ_CADENCE');
    nextReadAt = Date.now() + options.minReadIntervalMs;
    const work = observe(symbol, context);
    pending = { key, work };
    try { return structuredClone(await work); } finally { pending = undefined; }
  };
}
