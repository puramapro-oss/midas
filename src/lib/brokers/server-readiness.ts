import 'server-only';

import type { Exchange } from 'ccxt';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { assertVantageMetaApiIdentity, createVantageMetaApiReadonlyConnector } from './metaapi/server-config.ts';

type ServerEnvironment = Readonly<Record<string, string | undefined>>;

export type ProviderProbe = Readonly<{
  status: 'up' | 'down' | 'not_configured' | 'disabled';
  evidence: 'authenticated_read_only_get' | 'authenticated_read_only_request' | 'none';
  latencyMs: number;
  checks: readonly string[];
  missing?: readonly string[];
  reason?: 'configuration_missing' | 'invalid_configuration' | 'provider_rejected' | 'unsafe_permissions' | 'provider_disabled';
  target?: 'testnet' | 'production';
  permissions?: Readonly<{
    trading: 'disabled' | 'enabled' | 'unknown';
    withdrawals: 'disabled' | 'enabled' | 'unknown';
  }>;
}>;

export type BrokerReadiness = Readonly<{
  success: boolean;
  mode: 'read_only';
  liveTradingEnabled: false;
  providers: Readonly<{ metaapi: ProviderProbe; binance: ProviderProbe; kraken: ProviderProbe }>;
}>;

type ReadonlyBinanceClient = Pick<Exchange, 'fetchBalance' | 'close'>;
type BinanceClientFactory = (options: { apiKey: string; secret: string; testnet: boolean }) => ReadonlyBinanceClient;
type ReadonlyKrakenClient = Pick<Exchange, 'fetchBalance' | 'fetchOpenOrders' | 'fetchClosedOrders' | 'close'>;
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
  try {
    await connector.connect();
    const status = await connector.getProvisioningStatus();
    assertVantageMetaApiIdentity(status);
    await connector.getPositions();
    result = {
      status: 'up', evidence: 'authenticated_read_only_get', latencyMs: Date.now() - startedAt,
      checks: ['account', 'provisioning_identity', 'positions'],
    };
  } catch {
    result = failed(startedAt, 'provider_rejected');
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
    permissions: { trading: 'disabled', withdrawals: 'disabled' },
  };
}

export async function probeKrakenReadonly(
  environment: ServerEnvironment = process.env,
  clientFactory: KrakenClientFactory = (options) => createExchangeClient('kraken', options),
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
    const balance = await withTimeout(client.fetchBalance(), TIMEOUT_MS);
    const openOrders = await withTimeout(client.fetchOpenOrders(undefined, undefined, 5), TIMEOUT_MS);
    const closedOrders = await withTimeout(client.fetchClosedOrders(undefined, undefined, 5), TIMEOUT_MS);
    const total = balance && typeof balance === 'object' && !Array.isArray(balance)
      ? (balance as { total?: unknown }).total : null;
    const amounts = total && typeof total === 'object' && !Array.isArray(total)
      ? Object.values(total as Record<string, unknown>) : [];
    const validBalance = total !== null && typeof total === 'object' && !Array.isArray(total)
      && amounts.every((amount) => amount === undefined
        || (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0));
    result = !validBalance || !Array.isArray(openOrders) || !Array.isArray(closedOrders)
      ? failed(startedAt, 'provider_rejected', { target: 'production' })
      : {
        status: 'up', evidence: 'authenticated_read_only_request', latencyMs: Date.now() - startedAt,
        checks: ['account', 'open_orders', 'closed_orders'], target: 'production',
        permissions: { trading: 'unknown', withdrawals: 'unknown' },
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
  const [metaapi, binance, kraken] = await Promise.all([
    probeMetaApiReadonly(environment),
    probeBinanceReadonly(environment),
    probeKrakenReadonly(environment),
  ]);
  return {
    success: metaapi.status === 'up' && kraken.status === 'up',
    mode: 'read_only',
    liveTradingEnabled: false,
    providers: { metaapi, binance, kraken },
  };
}
