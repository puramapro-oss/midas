import { z } from 'zod';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';

const common = { label: z.string().trim().min(1).max(50) };

export const brokerConnectionSchema = z.object({
    ...common,
    provider: z.literal('binance'),
    environment: z.enum(['testnet', 'mainnet_readonly']),
    apiKey: z.string().trim().min(10).max(256),
    secret: z.string().trim().min(10).max(256),
  }).strict();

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
  createBinance?: (input: BrokerConnectionInput) => ExchangeReader;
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

export function encryptedBrokerFields(input: BrokerConnectionInput) {
  return { identifier: input.apiKey, secret: input.secret };
}
