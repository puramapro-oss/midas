import { z } from 'zod';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { assertMtAccount } from '@/lib/data/mt-read-contract';

const common = { label: z.string().trim().min(1).max(50) };

export const brokerConnectionSchema = z.discriminatedUnion('provider', [
  z.object({
    ...common,
    provider: z.literal('binance'),
    environment: z.enum(['testnet', 'mainnet_readonly']),
    apiKey: z.string().trim().min(10).max(256),
    secret: z.string().trim().min(10).max(256),
  }).strict(),
  z.object({
    ...common,
    provider: z.literal('metaapi'),
    environment: z.literal('demo'),
    platform: z.enum(['mt4', 'mt5']),
    accountId: z.string().trim().min(1).max(128),
    token: z.string().trim().min(10).max(1024),
    region: z.string().trim().regex(/^[a-z0-9-]{2,32}$/),
  }).strict(),
]);

export type BrokerConnectionInput = z.infer<typeof brokerConnectionSchema>;

export type VerifiedBrokerConnection = {
  provider: 'binance' | 'metaapi';
  environment: 'testnet' | 'mainnet_readonly' | 'demo';
  platform: 'mt4' | 'mt5' | null;
  region: string | null;
  permissions: ['read'];
  ordersEnabled: false;
  verifiedAt: string;
};

type ExchangeReader = { fetchBalance(): Promise<unknown>; close?(): Promise<void> };
type Dependencies = {
  createBinance?: (input: Extract<BrokerConnectionInput, { provider: 'binance' }>) => ExchangeReader;
  fetchImpl?: typeof fetch;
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

  if (input.provider === 'binance') {
    const client = dependencies.createBinance?.(input) ?? createExchangeClient('binance', {
      apiKey: input.apiKey,
      secret: input.secret,
      testnet: input.environment === 'testnet',
    });
    try {
      const balance = await withTimeout(client.fetchBalance(), dependencies.timeoutMs ?? 10_000);
      assertBalance(balance);
    } finally {
      await client.close?.().catch(() => undefined);
    }
    return { input, verified: { provider: 'binance', environment: input.environment, platform: null,
      region: null, permissions: ['read'], ordersEnabled: false, verifiedAt } };
  }

  const response = await (dependencies.fetchImpl ?? fetch)(
    `https://mt-client-api-v1.${input.region}.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(input.accountId)}/account-information`,
    { method: 'GET', headers: { 'auth-token': input.token }, signal: AbortSignal.timeout(dependencies.timeoutMs ?? 10_000), cache: 'no-store' },
  );
  if (!response.ok) throw new Error('PROVIDER_REJECTED');
  const account = await response.json();
  assertMtAccount(account);
  if ((account as unknown as { type?: unknown }).type !== 'ACCOUNT_TRADE_MODE_DEMO') throw new Error('DEMO_REQUIRED');
  return { input, verified: { provider: 'metaapi', environment: 'demo', platform: input.platform,
    region: input.region, permissions: ['read'], ordersEnabled: false, verifiedAt } };
}

export function encryptedBrokerFields(input: BrokerConnectionInput) {
  return input.provider === 'binance'
    ? { identifier: input.apiKey, secret: input.secret }
    : { identifier: input.accountId, secret: input.token };
}
