import 'server-only';

import type { Exchange } from 'ccxt';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { BrokerReadError } from '@/lib/data/broker-read.ts';
import { BrokerValidationError } from './errors.ts';
import { BrokerStaleQuoteError } from '../data/mt-read-contract.ts';
import { assertVantageMetaApiIdentity, assertVantageMetaApiTradingAccount,
  createVantageMetaApiReadonlyConnector } from './metaapi/server-config.ts';

type ServerEnvironment = Readonly<Record<string, string | undefined>>;

export type ProviderProbe = Readonly<{
  status: 'up' | 'down' | 'not_configured' | 'disabled';
  evidence: 'authenticated_read_only_get' | 'authenticated_read_only_request' | 'none';
  latencyMs: number;
  checks: readonly string[];
  missing?: readonly string[];
  reason?: 'configuration_missing' | 'invalid_configuration' | 'provider_rejected' | 'provider_rate_limited' | 'provider_connection_failed' | 'unsafe_permissions' | 'provider_disabled' | 'market_quote_unavailable' | 'market_quote_stale';
  quoteObservedAt?: string;
  quoteMaxAgeMs?: number;
  failedCheck?: string;
  httpStatus?: number;
  target?: 'testnet' | 'production';
  permissions?: Readonly<{
    trading: 'disabled' | 'enabled' | 'unknown';
    funding: 'disabled' | 'enabled' | 'unknown';
    withdrawals: 'disabled' | 'enabled' | 'unknown';
  }>;
  networkRestriction?: 'restricted' | 'unrestricted' | 'unknown';
}>;

export type BrokerReadiness = Readonly<{
  success: boolean;
  mode: 'read_only';
  liveTradingEnabled: false;
  providers: Readonly<{ metaapi: ProviderProbe; binance: ProviderProbe; kraken: ProviderProbe }>;
}>;

type ReadonlyBinanceClient = Pick<Exchange, 'fetchBalance' | 'close'>;
type BinanceClientFactory = (options: { apiKey: string; secret: string; testnet: boolean }) => ReadonlyBinanceClient;
type ReadonlyKrakenClient = Pick<Exchange, 'fetchBalance' | 'fetchOpenOrders' | 'fetchClosedOrders' | 'close'> & {
  privatePostGetApiKeyInfo(): Promise<unknown>;
};
type KrakenClientFactory = (options: { apiKey: string; secret: string; testnet: false }) => ReadonlyKrakenClient;

const REQUIRED_METAAPI = ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID', 'METAAPI_REGION'] as const;
const REQUIRED_KRAKEN = ['KRAKEN_API_KEY', 'KRAKEN_API_SECRET'] as const;
const TIMEOUT_MS = 10_000;

function missing(environment: ServerEnvironment, names: readonly string[]): string[] {
  return names.filter((name) => !environment[name]?.trim());
}

function configuredBoolean(value: string | undefined, fallback: boolean): boolean | null {
  if (value === undefined || value.trim() === '') return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return null;
}

function unavailable(startedAt: number, missingNames: readonly string[]): ProviderProbe {
  return {
    status: 'not_configured', evidence: 'none', latencyMs: Date.now() - startedAt,
    checks: [], missing: missingNames, reason: 'configuration_missing',
  };
}

function failed(startedAt: number, reason: ProviderProbe['reason'], extras: Partial<ProviderProbe> = {}): ProviderProbe {
  return {
    status: 'down',
    evidence: reason === 'invalid_configuration' ? 'none' : 'authenticated_read_only_get',
    latencyMs: Date.now() - startedAt,
    checks: [], reason, ...extras,
  };
}

function metaApiFailureReason(error: unknown, failedCheck: string): ProviderProbe['reason'] {
  if (failedCheck === 'eurusd_quote' && error instanceof BrokerStaleQuoteError) return 'market_quote_stale';
  if (failedCheck === 'eurusd_quote' && error instanceof BrokerValidationError) return 'market_quote_unavailable';
  if (error instanceof BrokerReadError) {
    if (error.status === 429 || error.status === 418 || error.retryAfterMs !== undefined) {
      return 'provider_rate_limited';
    }
    if (error.status === 0 && (error.state === 'unknown' || error.state === 'cancelled')) {
      return 'provider_connection_failed';
    }
  }
  return 'provider_rejected';
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function probeMetaApiReadonly(
  environment: ServerEnvironment = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderProbe> {
  const startedAt = Date.now();
  const missingNames = missing(environment, REQUIRED_METAAPI);
  if (missingNames.length) return unavailable(startedAt, missingNames);
  if (configuredBoolean(environment.LIVE_TRADING_ENABLED, false) !== false) {
    return failed(startedAt, 'invalid_configuration');
  }

  let connector: ReturnType<typeof createVantageMetaApiReadonlyConnector>;
  try {
    connector = createVantageMetaApiReadonlyConnector(
      'ovh-readiness',
      { fetchImpl, timeoutMs: TIMEOUT_MS },
      environment,
    );
  } catch {
    return failed(startedAt, 'invalid_configuration');
  }
  let result: ProviderProbe;
  const checks: string[] = [];
  let failedCheck = 'account_server';
  try {
    await connector.connect();
    const account = await connector.getAccountDetails();
    assertVantageMetaApiTradingAccount(account);
    checks.push('account_server');
    failedCheck = 'provisioning_identity';
    let provisioningCheck = 'provisioning_identity';
    try {
      const status = await connector.getProvisioningStatus();
      assertVantageMetaApiIdentity(status);
    } catch (error) {
      if (!(error instanceof BrokerReadError) || error.status !== 403) throw error;
      provisioningCheck = 'provisioning_scope_denied';
    }
    checks.push(provisioningCheck);
    failedCheck = 'positions';
    await connector.getPositions();
    checks.push('positions');
    failedCheck = 'history';
    const historyEnd = new Date();
    const historyStart = new Date(historyEnd.getTime() - 30 * 24 * 60 * 60 * 1000);
    await connector.getHistory(historyStart, historyEnd, 50);
    checks.push('history');
    failedCheck = 'eurusd_quote';
    await connector.getMarketSnapshot('EUR/USD');
    checks.push('eurusd_quote');
    result = {
      status: 'up', evidence: 'authenticated_read_only_get', latencyMs: Date.now() - startedAt,
      checks,
      permissions: { trading: 'enabled', funding: 'unknown', withdrawals: 'unknown' },
    };
  } catch (error) {
    result = failed(startedAt, metaApiFailureReason(error, failedCheck), { checks, failedCheck,
      ...(error instanceof BrokerStaleQuoteError ? { quoteObservedAt: new Date(error.observedAt).toISOString(),
        quoteMaxAgeMs: error.maxAgeMs } : {}),
      ...(error instanceof BrokerReadError ? { httpStatus: error.status } : {}) });
  }
  try {
    await connector.disconnect();
  } catch {
    return failed(startedAt, 'provider_rejected');
  }
  return result;
}

export async function probeBinanceReadonly(
  _environment: ServerEnvironment = process.env,
  _clientFactory: BinanceClientFactory = (options) => createExchangeClient('binance', options),
): Promise<ProviderProbe> {
  return {
    status: 'disabled', evidence: 'none', latencyMs: 0, checks: [], reason: 'provider_disabled',
    permissions: { trading: 'disabled', funding: 'disabled', withdrawals: 'disabled' },
  };
}

export async function probeKrakenReadonly(
  environment: ServerEnvironment = process.env,
  clientFactory: KrakenClientFactory = (options) => createExchangeClient('kraken', options) as unknown as ReadonlyKrakenClient,
): Promise<ProviderProbe> {
  const startedAt = Date.now();
  const missingNames = missing(environment, REQUIRED_KRAKEN);
  if (missingNames.length) return unavailable(startedAt, missingNames);
  if (configuredBoolean(environment.LIVE_TRADING_ENABLED, false) !== false) {
    return failed(startedAt, 'invalid_configuration');
  }

  let client: ReadonlyKrakenClient;
  try {
    client = clientFactory({
      apiKey: environment.KRAKEN_API_KEY!.trim(),
      secret: environment.KRAKEN_API_SECRET!.trim(),
      testnet: false,
    });
  } catch {
    return failed(startedAt, 'invalid_configuration', { target: 'production' });
  }

  let result: ProviderProbe;
  try {
    const keyInfoResponse = await withTimeout(client.privatePostGetApiKeyInfo(), TIMEOUT_MS);
    const balance = await withTimeout(client.fetchBalance(), TIMEOUT_MS);
    const openOrders = await withTimeout(client.fetchOpenOrders(undefined, undefined, 5), TIMEOUT_MS);
    const closedOrders = await withTimeout(client.fetchClosedOrders(undefined, undefined, 5), TIMEOUT_MS);
    const keyInfo = keyInfoResponse && typeof keyInfoResponse === 'object' && !Array.isArray(keyInfoResponse)
      ? keyInfoResponse as { error?: unknown; result?: unknown } : null;
    const apiErrors = keyInfo?.error;
    const apiKeyInfo = keyInfo?.result && typeof keyInfo.result === 'object' && !Array.isArray(keyInfo.result)
      ? keyInfo.result as { permissions?: unknown; ip_allowlist?: unknown } : null;
    const permissionNames = apiKeyInfo?.permissions;
    // Kraken's authenticated GetApiKeyInfo response uses the wire field
    // `ip_allowlist`; keeping the provider spelling makes schema drift fail closed.
    const ipAllowlist = apiKeyInfo?.ip_allowlist;
    const validKeyInfo = Array.isArray(apiErrors) && apiErrors.length === 0
      && Array.isArray(permissionNames) && permissionNames.every((permission) => typeof permission === 'string')
      && Array.isArray(ipAllowlist) && ipAllowlist.every((entry) => typeof entry === 'string');
    const permissions = new Set(validKeyInfo ? permissionNames as string[] : []);
    const canModifyTrades = permissions.has('modify-trades');
    const canCloseTrades = permissions.has('close-trades');
    let trading: NonNullable<ProviderProbe['permissions']>['trading'] = 'disabled';
    if (canModifyTrades && canCloseTrades) trading = 'enabled';
    else if (canModifyTrades || canCloseTrades) trading = 'unknown';
    const withdrawals = permissions.has('withdraw-funds')
      || permissions.has('add-withdraw-address') || permissions.has('update-withdraw-address')
      ? 'enabled' : 'disabled';
    const funding = permissions.has('add-funds') || permissions.has('withdraw-funds') || permissions.has('earn-funds')
      ? 'enabled' : 'disabled';
    const safePermissions = { trading, funding, withdrawals } as const;
    const networkRestriction = validKeyInfo && ipAllowlist.length > 0 ? 'restricted' : 'unrestricted';
    const total = balance && typeof balance === 'object' && !Array.isArray(balance)
      ? (balance as { total?: unknown }).total : null;
    const amounts = total && typeof total === 'object' && !Array.isArray(total)
      ? Object.values(total as Record<string, unknown>) : [];
    const validBalance = total !== null && typeof total === 'object' && !Array.isArray(total)
      && amounts.every((amount) => amount === undefined
        || (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0));
    result = !validKeyInfo || !validBalance || !Array.isArray(openOrders) || !Array.isArray(closedOrders)
      ? failed(startedAt, 'provider_rejected', { target: 'production' })
      : funding === 'enabled' || withdrawals === 'enabled'
        ? failed(startedAt, 'unsafe_permissions', {
          evidence: 'authenticated_read_only_request', target: 'production',
          checks: ['api_key_info'], permissions: safePermissions, networkRestriction,
        })
      : {
        status: 'up', evidence: 'authenticated_read_only_request', latencyMs: Date.now() - startedAt,
        checks: ['api_key_info', 'account', 'open_orders', 'closed_orders'], target: 'production',
        permissions: safePermissions, networkRestriction,
      };
  } catch {
    result = failed(startedAt, 'provider_rejected', { target: 'production' });
  }
  try {
    await client.close?.();
  } catch {
    return failed(startedAt, 'provider_rejected', { target: 'production' });
  }
  return result;
}

export async function getBrokerReadiness(environment: ServerEnvironment = process.env): Promise<BrokerReadiness> {
  const [binance, kraken] = await Promise.all([
    probeBinanceReadonly(environment),
    probeKrakenReadonly(environment),
  ]);
  const metaapi: ProviderProbe = {
    status: 'disabled', evidence: 'none', latencyMs: 0, checks: [], reason: 'provider_disabled',
  };
  return {
    success: kraken.status === 'up',
    mode: 'read_only',
    liveTradingEnabled: false,
    providers: { metaapi, binance, kraken },
  };
}
