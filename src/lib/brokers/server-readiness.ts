import 'server-only';

import type { Exchange } from 'ccxt';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { assertVantageMetaApiIdentity, createVantageMetaApiReadonlyConnector } from './metaapi/server-config.ts';

type ServerEnvironment = Readonly<Record<string, string | undefined>>;

export type ProviderProbe = Readonly<{
  status: 'up' | 'down' | 'not_configured';
  evidence: 'authenticated_read_only_get' | 'none';
  latencyMs: number;
  checks: readonly string[];
  missing?: readonly string[];
  reason?: 'configuration_missing' | 'invalid_configuration' | 'provider_rejected' | 'unsafe_permissions';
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
  providers: Readonly<{ metaapi: ProviderProbe; binance: ProviderProbe }>;
}>;

type ReadonlyBinanceClient = Pick<Exchange, 'fetchBalance' | 'close'>;
type BinanceClientFactory = (options: { apiKey: string; secret: string; testnet: boolean }) => ReadonlyBinanceClient;

const REQUIRED_METAAPI = ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID', 'METAAPI_REGION'] as const;
const REQUIRED_BINANCE = ['BINANCE_API_KEY', 'BINANCE_API_SECRET'] as const;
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

function permission(value: unknown): 'disabled' | 'enabled' | 'unknown' {
  return value === false ? 'disabled' : value === true ? 'enabled' : 'unknown';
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
  environment: ServerEnvironment = process.env,
  clientFactory: BinanceClientFactory = (options) => createExchangeClient('binance', options),
): Promise<ProviderProbe> {
  const startedAt = Date.now();
  const missingNames = missing(environment, REQUIRED_BINANCE);
  if (missingNames.length) return unavailable(startedAt, missingNames);
  if (configuredBoolean(environment.LIVE_TRADING_ENABLED, false) !== false) {
    return failed(startedAt, 'invalid_configuration');
  }
  const testnet = configuredBoolean(environment.BINANCE_TESTNET, true);
  if (testnet === null) return failed(startedAt, 'invalid_configuration');

  let client: ReadonlyBinanceClient;
  try {
    client = clientFactory({
      apiKey: environment.BINANCE_API_KEY!.trim(),
      secret: environment.BINANCE_API_SECRET!.trim(),
      testnet,
    });
  } catch {
    return failed(startedAt, 'invalid_configuration', { target: testnet ? 'testnet' : 'production' });
  }
  let result: ProviderProbe;
  try {
    const balance = await withTimeout(client.fetchBalance(), TIMEOUT_MS);
    if (!balance || typeof balance !== 'object') {
      result = failed(startedAt, 'provider_rejected', { target: testnet ? 'testnet' : 'production' });
    } else {
      const info = 'info' in balance && balance.info && typeof balance.info === 'object'
        ? balance.info as Record<string, unknown> : {};
      const permissions = {
        trading: permission(info.canTrade),
        withdrawals: permission(info.canWithdraw),
      } as const;
      result = !testnet && (permissions.trading !== 'disabled' || permissions.withdrawals !== 'disabled')
        ? failed(startedAt, 'unsafe_permissions', { target: 'production', permissions })
        : {
          status: 'up', evidence: 'authenticated_read_only_get', latencyMs: Date.now() - startedAt,
          checks: ['account'], target: testnet ? 'testnet' : 'production', permissions,
        };
    }
  } catch {
    result = failed(startedAt, 'provider_rejected', { target: testnet ? 'testnet' : 'production' });
  }
  try {
    await client.close?.();
  } catch {
    return failed(startedAt, 'provider_rejected', { target: testnet ? 'testnet' : 'production' });
  }
  return result;
}

export async function getBrokerReadiness(environment: ServerEnvironment = process.env): Promise<BrokerReadiness> {
  const [metaapi, binance] = await Promise.all([
    probeMetaApiReadonly(environment),
    probeBinanceReadonly(environment),
  ]);
  return {
    success: metaapi.status === 'up' && binance.status === 'up',
    mode: 'read_only',
    liveTradingEnabled: false,
    providers: { metaapi, binance },
  };
}
