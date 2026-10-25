import { z } from 'zod';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { MetaApiConnector } from '@/lib/brokers/metaapi/connector';
import { BrokerReadError } from '@/lib/data/broker-read';
import { metaApiCredentialsSchema } from './credentials';
import { assertVantageMetaApiIdentity, VANTAGE_METAAPI_IDENTITY } from './metaapi/identity';

const common = { label: z.string().trim().min(1).max(50) };

export const brokerConnectionSchema = z.discriminatedUnion('provider', [
  z.object({ ...common, provider: z.literal('kraken'), environment: z.literal('mainnet_readonly'),
    apiKey: z.string().trim().min(10).max(256), secret: z.string().trim().min(10).max(256) }).strict(),
  z.object({ ...common, provider: z.literal('metaapi'), environment: z.enum(['demo', 'mainnet_readonly']),
    platform: z.enum(['mt4', 'mt5']), accountId: z.string().trim().min(3).max(128),
    token: metaApiCredentialsSchema.shape.token, region: z.string().trim().regex(/^[a-z0-9-]{2,32}$/) }).strict(),
]).superRefine((input, context) => {
  if (input.provider === 'metaapi' && input.environment === 'mainnet_readonly' &&
      input.platform !== VANTAGE_METAAPI_IDENTITY.platform) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['platform'],
      message: 'Vantage mainnet is MT4 only' });
  }
});

export type BrokerConnectionInput = z.infer<typeof brokerConnectionSchema>;

export type VerifiedBrokerConnection = {
  provider: 'kraken' | 'metaapi';
  environment: 'testnet' | 'mainnet_readonly' | 'demo';
  platform: 'mt4' | 'mt5' | null;
  region: string | null;
  permissions: ['read'];
  ordersEnabled: false;
  verifiedAt: string;
};

type ExchangeReader = { fetchBalance(): Promise<unknown>; close?(): Promise<void> };
type MetaApiReader = {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getAccountDetails(): Promise<{ equity: number; balance: number; currency: string; server?: string; platform?: string; type?: string }>;
  getProvisioningStatus(): Promise<{ id: string; name: string; server: string; platform: 'mt4' | 'mt5'; state: string; connectionStatus: string }>;
};
type Dependencies = {
  createKraken?: (input: Extract<BrokerConnectionInput, { provider: 'kraken' }>) => ExchangeReader;
  createMetaApi?: (input: Extract<BrokerConnectionInput, { provider: 'metaapi' }>) => MetaApiReader;
  now?: () => Date;
  timeoutMs?: number;
};

function assertBalance(value: unknown): void {
  if (!value || typeof value !== 'object') throw new Error('INVALID_BALANCE');
  const total = (value as { total?: unknown }).total;
  if (!total || typeof total !== 'object') throw new Error('INVALID_BALANCE');
  for (const amount of Object.values(total as Record<string, unknown>)) {
    if (amount !== undefined && (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0)) {
      throw new Error('INVALID_BALANCE');
    }
  }
}

function assertMetaApiAccount(value: { equity: number; balance: number; currency: string }): void {
  if (![value.equity, value.balance].every(amount => Number.isFinite(amount)) ||
      typeof value.currency !== 'string' || value.currency.length < 2) throw new Error('INVALID_METAAPI_ACCOUNT');
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('VALIDATION_TIMEOUT')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function validateBrokerConnection(raw: unknown, dependencies: Dependencies = {}): Promise<{
  input: BrokerConnectionInput;
  verified: VerifiedBrokerConnection;
}> {
  const input = brokerConnectionSchema.parse(raw);
  const verifiedAt = (dependencies.now ?? (() => new Date()))().toISOString();

  if (input.provider === 'metaapi') {
    const client: MetaApiReader = dependencies.createMetaApi?.(input) ?? new MetaApiConnector(
      { token: input.token, accountId: input.accountId, region: input.region },
      { userId: 'broker-connection-validation',
        baseUrl: `https://mt-client-api-v1.${input.region}.agiliumtrade.ai`,
        provisioningBaseUrl: 'https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai',
        timeoutMs: dependencies.timeoutMs ?? 10_000 },
    );
    try {
      await withTimeout(client.connect(), dependencies.timeoutMs ?? 10_000);
      const account = await withTimeout(client.getAccountDetails(), dependencies.timeoutMs ?? 10_000);
      assertMetaApiAccount(account);
      try {
        const status = await withTimeout(client.getProvisioningStatus(), dependencies.timeoutMs ?? 10_000);
        if (status.id !== input.accountId) throw new Error('METAAPI_ACCOUNT_IDENTITY_UNCONFIRMED');
        if (input.environment === 'mainnet_readonly') assertVantageMetaApiIdentity(status);
        else if (status.platform !== input.platform || status.state !== 'DEPLOYED' || status.connectionStatus !== 'CONNECTED') {
          throw new Error('METAAPI_ACCOUNT_NOT_CONNECTED');
        }
      } catch (error) {
        // Management permissions are independent of terminal read access.
        // Only a typed management 403 permits this read-only proof; account
        // reads, platform and real/demo identity must still be confirmed.
        if (!(error instanceof BrokerReadError) || error.status !== 403) throw error;
        const expectedType = input.environment === 'demo' ? 'ACCOUNT_TRADE_MODE_DEMO' : 'ACCOUNT_TRADE_MODE_REAL';
        const serverMatches = input.environment !== 'mainnet_readonly' || account.server === VANTAGE_METAAPI_IDENTITY.server;
        if (account.platform !== input.platform || account.type !== expectedType || !serverMatches) {
          throw new Error('METAAPI_ACCOUNT_IDENTITY_UNCONFIRMED');
        }
      }
    } finally {
      await client.disconnect().catch(() => undefined);
    }
    return { input, verified: { provider: 'metaapi', environment: input.environment, platform: input.platform,
      region: input.region, permissions: ['read'], ordersEnabled: false, verifiedAt } };
  }

  const client = dependencies.createKraken?.(input) ?? createExchangeClient('kraken', {
      apiKey: input.apiKey,
      secret: input.secret,
      testnet: false,
    });
  try {
    const balance = await withTimeout(client.fetchBalance(), dependencies.timeoutMs ?? 10_000);
    assertBalance(balance);
  } finally {
    await client.close?.().catch(() => undefined);
  }
  return { input, verified: { provider: 'kraken', environment: input.environment, platform: null,
    region: null, permissions: ['read'], ordersEnabled: false, verifiedAt } };
}

export function encryptedBrokerFields(input: BrokerConnectionInput) {
  return input.provider === 'kraken'
    ? { identifier: input.apiKey, secret: input.secret }
    : { identifier: input.accountId, secret: input.token };
}
