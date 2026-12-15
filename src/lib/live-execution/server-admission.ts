import type { Exchange } from 'ccxt';
import { decrypt } from '@/lib/exchange/encryption';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { MetaApiConnector } from '@/lib/brokers/metaapi/connector';
import { createServiceClient } from '@/lib/supabase/server';
import { KrakenExecutionAdapter, MetaApiExecutionAdapter } from './adapters';
import { PostgresLiveExecutionLedger } from './postgres-ledger';
import { createMetaApiTradeTransport } from './provider-transports';
import type { LiveAdmission } from './service';
import { krakenQuoteCashOwnFunds, liveSiblingBooks } from './reference-capital-gate';
import { isLiveProvider, type LiveProvider, type OwnFunds, type RiskContext } from './types';
import { hasLiveEntitlement } from './entitlement';
import { assertMetaApiOpeningProtection } from './metaapi-protection';
import { assertVantageMetaApiTradingAccount } from '@/lib/brokers/metaapi/identity';

type IntentRequest = { provider: LiveProvider; symbol: string; side: 'buy' | 'sell'; quantity: number; expectedPrice: number;
  operation?: 'open' | 'close'; limitPrice?: number; type?: 'market' | 'limit'; stopLoss?: number; takeProfit?: number };
type AuthorizationRow = { broker_connection_id: string | null; credential_source: 'system' | 'user';
  status: LiveAdmission['authorizationStatus']; consent_version: string; updated_at: string; approval_ref: string | null };
type ConnectionRow = { id: string; user_id: string; provider: LiveProvider; environment: string; platform: 'mt4' | 'mt5' | null;
  region: string | null; identifier_encrypted: string; identifier_iv: string; secret_encrypted: string; secret_iv: string;
  validation_state: LiveAdmission['connectionState']; permissions: string[]; updated_at: string };

function required(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new Error(`${name}_MISSING`);
  return value.trim();
}
function finite(value: unknown, name: string): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`${name}_INVALID`);
  return number;
}
function signedFinite(value: unknown, name: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`${name}_INVALID`);
  return number;
}

/** Missing or unusable Kraken ticker time must not become "now". Age stays with assertLiveRisk. */
function requireKrakenQuoteTime(timestamp: unknown): number {
  if (typeof timestamp !== 'number' || !Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error('MARKET_DATA_STALE');
  }
  return timestamp;
}

async function one<T>(promise: PromiseLike<{ data: unknown; error: unknown }>, name: string): Promise<T> {
  const { data, error } = await promise;
  if (error || !data) throw new Error(`${name}_UNAVAILABLE`);
  return data as T;
}

export async function loadServerLiveAdmission(ownerId: string, request: IntentRequest,
  purpose: 'submit' | 'cancel' = 'submit'): Promise<LiveAdmission> {
  if (!isLiveProvider(request.provider)) throw new Error('UNSUPPORTED_LIVE_PROVIDER');
  if (request.provider === 'metaapi') throw new Error('METAAPI_OPERATIONAL_PATH_RETIRED');
  const admissionStartedAt = Date.now();
  const root = createServiceClient();
  const midas = root.schema('midas');
  const loadAuthorization = () => one<AuthorizationRow>(midas.from('live_trading_authorizations').select(
    'broker_connection_id,credential_source,status,consent_version,updated_at,approval_ref')
    .eq('user_id', ownerId).eq('provider', request.provider).maybeSingle(), 'AUTHORIZATION');
  const loadKillSwitch = () => one<{ trading_halted: boolean }>(
    root.from('system_settings').select('trading_halted').eq('id', 1).single(), 'KILL_SWITCH');
  const loadSubscriptions = () => midas.from('subscriptions').select('id').eq('user_id', ownerId).eq('app_id', 'midas')
    .eq('status', 'active').in('plan', ['pro', 'ultra']).limit(1);
  const loadLegal = () => midas.from('legal_acceptances').select('doc_type').eq('user_id', ownerId)
    .in('doc_type', ['cgu', 'cgv', 'confidentialite']);
  const legalComplete = (rows: { doc_type: unknown }[] | null) => {
    const legalTypes = new Set((rows ?? []).map(row => row.doc_type));
    return ['cgu', 'cgv', 'confidentialite'].every(type => legalTypes.has(type));
  };
  // Capture before reading positions/daily risk. The durable reservation checks
  // that no other execution changed this account while those reads were in flight.
  const revision = await midas.rpc('live_execution_revision', { p_user_id: ownerId, p_provider: request.provider });
  if (revision.error || typeof revision.data !== 'string' || !/^\d+$/.test(revision.data)) throw new Error('RISK_SNAPSHOT_UNAVAILABLE');
  const [authorization, riskSettings, killSwitch, subscriptions, legal, positions, dailyRisk, siblingPositions, siblingDaily, siblingIntents] = await Promise.all([
    loadAuthorization(),
    one<Record<string, unknown>>(midas.from('user_risk_settings').select('*').eq('user_id', ownerId).eq('provider', request.provider).maybeSingle(), 'RISK_SETTINGS'),
    loadKillSwitch(), loadSubscriptions(), loadLegal(),
    midas.from('live_positions').select('symbol,signed_quantity,average_entry,provider_position_id').eq('user_id', ownerId).eq('provider', request.provider),
    midas.from('live_daily_risk').select('realized_pnl,fees').eq('user_id', ownerId).eq('provider', request.provider)
      .eq('risk_day', new Date().toISOString().slice(0, 10)).maybeSingle(),
    midas.from('live_positions').select('provider,signed_quantity').eq('user_id', ownerId),
    midas.from('live_daily_risk').select('provider,realized_pnl,fees').eq('user_id', ownerId)
      .eq('risk_day', new Date().toISOString().slice(0, 10)),
    midas.from('live_execution_intents').select('provider,intent').eq('user_id', ownerId).in('state', ['prepared', 'submitted', 'unknown']),
  ]);
  for (const result of [subscriptions, legal, positions, dailyRisk, siblingPositions, siblingDaily, siblingIntents]) {
    if (result.error) throw new Error('ADMISSION_DATABASE_UNAVAILABLE');
  }
  const subscriptionActive = Array.isArray(subscriptions.data) && subscriptions.data.length === 1;
  const legalAccepted = legalComplete(legal.data);
  const entitled = hasLiveEntitlement({ ownerId, credentialSource: authorization.credential_source, subscriptionActive }, process.env);
  const mayReduceRisk = purpose === 'cancel' || request.operation === 'close';
  if (authorization.status !== 'approved' || !entitled || !legalAccepted || typeof killSwitch.trading_halted !== 'boolean' ||
      typeof riskSettings.emergency_stop !== 'boolean' ||
      (!mayReduceRisk && (killSwitch.trading_halted || riskSettings.emergency_stop))) throw new Error('LIVE_ADMISSION_BLOCKED');
  const limits: RiskContext['limits'] = {
    maxOrderNotional: finite(riskSettings.max_order_notional, 'MAX_ORDER_NOTIONAL'),
    maxExposure: finite(riskSettings.max_exposure, 'MAX_EXPOSURE'),
    maxDailyLoss: finite(riskSettings.max_daily_loss, 'MAX_DAILY_LOSS'),
    maxOpenPositions: finite(riskSettings.max_open_positions, 'MAX_OPEN_POSITIONS'),
    maxLeverage: finite(riskSettings.max_leverage, 'MAX_LEVERAGE'),
    maxDataAgeMs: finite(riskSettings.max_data_age_ms, 'MAX_DATA_AGE'),
    maxSpreadBps: finite(riskSettings.max_spread_bps, 'MAX_SPREAD'),
    maxSlippageBps: finite(riskSettings.max_slippage_bps, 'MAX_SLIPPAGE'),
  };
  const positionRows = positions.data ?? [];
  const requestedPosition = positionRows.find(row => String((row as Record<string, unknown>).symbol) === request.symbol) as
    Record<string, unknown> | undefined;
  const positionSignedQuantity = requestedPosition ? signedFinite(requestedPosition.signed_quantity, 'POSITION_QUANTITY') : 0;
  const providerPositionId = typeof requestedPosition?.provider_position_id === 'string' ? requestedPosition.provider_position_id : undefined;
  let currentExposure = 0;
  const daily = dailyRisk.data as { realized_pnl?: unknown; fees?: unknown } | null;
  const dailyLoss = Math.max(0, -(signedFinite(daily?.realized_pnl ?? 0, 'DAILY_PNL') - finite(daily?.fees ?? 0, 'DAILY_FEES')));
  const siblingBooks = liveSiblingBooks(request.provider, siblingPositions.data, siblingDaily.data, siblingIntents.data);

  let connection: ConnectionRow | null = null;
  let identifier: string;
  let secret: string;
  if (authorization.credential_source === 'system') {
    if (required(process.env.MIDAS_PERSONAL_OWNER_ID, 'MIDAS_PERSONAL_OWNER_ID') !== ownerId) throw new Error('SYSTEM_OWNER_MISMATCH');
    if (request.provider === 'kraken') {
      identifier = required(process.env.KRAKEN_API_KEY, 'KRAKEN_API_KEY'); secret = required(process.env.KRAKEN_API_SECRET, 'KRAKEN_API_SECRET');
    } else {
      identifier = required(process.env.METAAPI_ACCOUNT_ID, 'METAAPI_ACCOUNT_ID'); secret = required(process.env.METAAPI_TOKEN, 'METAAPI_TOKEN');
    }
  } else {
    connection = await one<ConnectionRow>(midas.from('broker_connections').select(
      'id,user_id,provider,environment,platform,region,identifier_encrypted,identifier_iv,secret_encrypted,secret_iv,validation_state,permissions,updated_at')
      .eq('id', authorization.broker_connection_id).eq('user_id', ownerId).eq('provider', request.provider).maybeSingle(), 'CONNECTION');
    identifier = decrypt(connection.identifier_encrypted, connection.identifier_iv);
    secret = decrypt(connection.secret_encrypted, connection.secret_iv);
  }

  let adapter: LiveAdmission['adapter']; let close: (() => Promise<void>) | undefined;
  let tradingPermission: RiskContext['tradingPermission'] = 'unknown'; let withdrawalsEnabled = true;
  let quantityMultiplier = 1;
  let referencePrice = Number.POSITIVE_INFINITY;
  let marketObservedAt = 0; let observedSpreadBps = Number.POSITIVE_INFINITY; let estimatedSlippageBps = Number.POSITIVE_INFINITY;
  let ownFunds: OwnFunds | undefined;
  let ownFundsFault: string | undefined = 'REFERENCE_CAPITAL_UNAVAILABLE';
  if (request.provider === 'kraken') {
    const exchange = createExchangeClient('kraken', { apiKey: identifier, secret, testnet: false }) as Exchange & { privatePostGetApiKeyInfo(): Promise<unknown> };
    const [keyInfoRaw, market] = await Promise.all([exchange.privatePostGetApiKeyInfo(), purpose === 'submit' ?
      Promise.all([exchange.fetchTicker(request.symbol), exchange.fetchOrderBook(request.symbol, 10)]) : null]);
    const keyInfo = keyInfoRaw as { error?: unknown; result?: { permissions?: unknown; ip_allowlist?: unknown } };
    if (!Array.isArray(keyInfo.error) || keyInfo.error.length || !Array.isArray(keyInfo.result?.permissions) || !Array.isArray(keyInfo.result?.ip_allowlist)) throw new Error('KRAKEN_KEY_INFO_INVALID');
    const providerPermissions = new Set(keyInfo.result.permissions as string[]);
    tradingPermission = providerPermissions.has('modify-trades') && providerPermissions.has('close-trades') ? 'enabled' : 'disabled';
    withdrawalsEnabled = providerPermissions.has('withdraw-funds') || providerPermissions.has('add-funds') ||
      providerPermissions.has('earn-funds') ||
      providerPermissions.has('add-withdraw-address') || providerPermissions.has('update-withdraw-address');
    if (keyInfo.result.ip_allowlist.length === 0) throw new Error('KRAKEN_IP_ALLOWLIST_REQUIRED');
    if (market) {
      const [ticker, book] = market;
      const bid = finite(ticker.bid, 'KRAKEN_BID'), ask = finite(ticker.ask, 'KRAKEN_ASK');
      const middle = (bid + ask) / 2; observedSpreadBps = middle > 0 ? ((ask - bid) / middle) * 10_000 : Number.POSITIVE_INFINITY;
      marketObservedAt = requireKrakenQuoteTime(ticker.timestamp);
      let remaining = request.quantity, quote = 0;
      for (const level of request.side === 'buy' ? (book.asks ?? []) : (book.bids ?? [])) {
        const price = finite(level[0], 'KRAKEN_BOOK_PRICE'), amount = finite(level[1], 'KRAKEN_BOOK_AMOUNT');
        const used = Math.min(remaining, amount); quote += used * price; remaining -= used; if (remaining <= 0) break;
      }
      estimatedSlippageBps = remaining > 0 ? Number.POSITIVE_INFINITY : Math.abs((quote / request.quantity - request.expectedPrice) / request.expectedPrice) * 10_000;
      referencePrice = Math.max(ask, quote / request.quantity);
      // After the ticker clock. Balance is own-funds proof only. An outage must not trap a reducing close.
      // Quote cash only. Other assets and a missing credit field stay unproven.
      let krakenCapital: ReturnType<typeof krakenQuoteCashOwnFunds>;
      try {
        const balance = await exchange.fetchBalance();
        krakenCapital = krakenQuoteCashOwnFunds({
          symbol: request.symbol, total: balance.total,
          credit: (balance as { credit?: unknown }).credit, observedAt: balance.timestamp,
        });
      } catch {
        krakenCapital = { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
      }
      if ('ownFunds' in krakenCapital) { ownFunds = krakenCapital.ownFunds; ownFundsFault = undefined; }
      else ownFundsFault = krakenCapital.fault;
      const exposures = await Promise.all(positionRows.map(async row => {
        const value = row as Record<string, unknown>;
        const positionTicker = await exchange.fetchTicker(String(value.symbol));
        const last = finite(positionTicker.last, 'KRAKEN_POSITION_PRICE');
        return Math.abs(signedFinite(value.signed_quantity, 'POSITION_QUANTITY')) * Math.max(last, finite(value.average_entry, 'POSITION_ENTRY'));
      }));
      currentExposure = exposures.reduce((sum, value) => sum + value, 0);
    }
    adapter = new KrakenExecutionAdapter(exchange);
    close = async () => { await exchange.close?.(); };
  } else {
    const region = connection?.region ?? required(process.env.METAAPI_REGION, 'METAAPI_REGION');
    const connector = new MetaApiConnector({ token: secret, accountId: identifier, region }, { userId: ownerId,
      baseUrl: `https://mt-client-api-v1.${region}.agiliumtrade.ai`, timeoutMs: 10_000 });
    await connector.connect();
    const [quote, specification, account] = await Promise.all([
      connector.getMarketSnapshot(request.symbol), connector.getLiveSymbolSpecification(request.symbol), connector.getAccountDetails(),
    ]);
    try {
      assertVantageMetaApiTradingAccount(account);
    } catch {
      throw new Error('METAAPI_ACCOUNT_TRADING_DISABLED');
    }
    if (specification.profitCurrency !== account.currency || account.currency !== 'USD') throw new Error('METAAPI_RISK_CURRENCY_UNSUPPORTED');
    if (request.quantity < specification.minVolume || request.quantity > specification.maxVolume ||
        Math.abs(request.quantity / specification.volumeStep - Math.round(request.quantity / specification.volumeStep)) > 1e-8) {
      throw new Error('METAAPI_VOLUME_INVALID');
    }
    quantityMultiplier = specification.contractSize;
    if (![quote.bid, quote.ask, quote.last].every(value => Number.isFinite(value) && value > 0) || quote.ask < quote.bid) {
      throw new Error('METAAPI_QUOTE_INVALID');
    }
    referencePrice = quote.ask;
    marketObservedAt = quote.timestamp; observedSpreadBps = ((quote.ask - quote.bid) / quote.last) * 10_000;
    const executablePrice = request.side === 'buy' ? quote.ask : quote.bid;
    // A tight spread says nothing about drift from the caller's expected price.
    // Preserve the spread floor and conservatively bound drift in either direction.
    estimatedSlippageBps = Math.max(observedSpreadBps / 2,
      Math.abs(executablePrice - request.expectedPrice) / request.expectedPrice * 10_000);
    const transport = createMetaApiTradeTransport({ token: secret, accountId: identifier, region });
    // Provider margin is an additional admission check, never a substitute for
    // notional caps, explicit permission confirmation or financial approval.
    // Canceling an opening order and closing a position do not open new exposure.
    if (purpose === 'submit' && (request.operation ?? 'open') === 'open') {
      assertMetaApiOpeningProtection(request, specification, quote);
      const margin = await transport.calculateMargin({ symbol: request.symbol.replace('/', ''),
        type: request.side === 'buy' ? 'ORDER_TYPE_BUY' : 'ORDER_TYPE_SELL', volume: request.quantity,
        openPrice: Math.max(request.expectedPrice, request.limitPrice ?? 0, quote.ask) });
      if (!Number.isFinite(account.freeMargin) || account.freeMargin <= margin) throw new Error('METAAPI_INSUFFICIENT_FREE_MARGIN');
    }
    const exposures = await Promise.all(positionRows.map(async row => {
      const value = row as Record<string, unknown>;
      const symbol = String(value.symbol);
      const [snapshot, positionSpecification] = await Promise.all([
        connector.getMarketSnapshot(symbol), connector.getLiveSymbolSpecification(symbol),
      ]);
      if (positionSpecification.profitCurrency !== account.currency) throw new Error('METAAPI_POSITION_RISK_CURRENCY_UNSUPPORTED');
      return Math.abs(signedFinite(value.signed_quantity, 'POSITION_QUANTITY')) * positionSpecification.contractSize *
        Math.max(snapshot.last, finite(value.average_entry, 'POSITION_ENTRY'));
    }));
    currentExposure = exposures.reduce((sum, value) => sum + value, 0);
    // The authenticated account-information response is the provider proof.
    // It is stricter and fresher than a manually maintained environment flag.
    tradingPermission = 'enabled'; withdrawalsEnabled = false;
    adapter = new MetaApiExecutionAdapter(transport);
    close = () => connector.disconnect();
  }
  const beforeDispatch = async (): Promise<boolean> => {
    const [plans, docs, currentConnection] = await Promise.all([
      loadSubscriptions(), loadLegal(),
      connection ? one<Pick<ConnectionRow, 'updated_at' | 'validation_state'>>(midas.from('broker_connections')
        .select('updated_at,validation_state').eq('id', connection.id).eq('user_id', ownerId)
        .eq('provider', request.provider).maybeSingle(), 'CONNECTION') : null,
    ]);
    // These volatile gates are read after the other checks before provider dispatch.
    const [current, settings, stop] = await Promise.all([
      loadAuthorization(),
      one<{ emergency_stop: boolean; version: number }>(midas.from('user_risk_settings').select('emergency_stop,version')
        .eq('user_id', ownerId).eq('provider', request.provider).maybeSingle(), 'RISK_SETTINGS'),
      loadKillSwitch(),
    ]);
    const stillEntitled = hasLiveEntitlement({ ownerId, credentialSource: current.credential_source,
      subscriptionActive: Array.isArray(plans.data) && plans.data.length === 1 }, process.env);
    if (current.status !== 'approved' || current.credential_source !== authorization.credential_source ||
        current.broker_connection_id !== authorization.broker_connection_id || current.consent_version !== authorization.consent_version ||
        !current.updated_at || current.updated_at !== authorization.updated_at || !current.approval_ref ||
        current.approval_ref !== authorization.approval_ref || !stillEntitled || plans.error || docs.error || !legalComplete(docs.data) ||
        !settings.version || settings.version !== riskSettings.version || typeof settings.emergency_stop !== 'boolean' ||
        typeof stop.trading_halted !== 'boolean' || (currentConnection && (currentConnection.validation_state !== 'verified_live' ||
          !currentConnection.updated_at || currentConnection.updated_at !== connection?.updated_at))) throw new Error('LIVE_ADMISSION_CHANGED');
    const halted = stop.trading_halted || settings.emergency_stop;
    if (halted && !mayReduceRisk) throw new Error('LIVE_ADMISSION_CHANGED');
    return halted;
  };
  const permissions = connection?.permissions ?? (tradingPermission === 'enabled' ? ['read', 'trade'] : ['read']);
  return { ownerId, credentialOwnerId: ownerId, credentialSource: authorization.credential_source,
    provider: request.provider, authorizationStatus: authorization.status,
    consentVersion: authorization.consent_version, subscriptionActive, legalAccepted,
    connectionState: connection?.validation_state ?? (tradingPermission === 'enabled' && !withdrawalsEnabled ? 'verified_live' : 'unavailable'),
    permissions, risk: { now: Date.now(), marketObservedAt, referencePrice, killSwitch: killSwitch.trading_halted ? 'armed' : 'clear',
      // Freshness measures this database read, not the date the switch was last changed.
      // Use the start of admission conservatively, including provider/network latency.
      killSwitchObservedAt: admissionStartedAt, tradingPermission, userEmergencyStop: riskSettings.emergency_stop !== false,
      withdrawalsEnabled, credentialProvider: request.provider, quantityMultiplier, currentExposure, dailyLoss,
      positionSignedQuantity, providerPositionId,
      openPositions: positionRows.length, observedSpreadBps, estimatedSlippageBps, limits,
      ...(ownFunds ? { ownFunds } : {}), ...(ownFundsFault ? { ownFundsFault } : {}), siblingBooks },
    ledger: new PostgresLiveExecutionLedger(midas, authorization.broker_connection_id, revision.data), adapter,
    brokerConnectionId: authorization.broker_connection_id, beforeDispatch, close };
}
