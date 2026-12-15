import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import type { BrokerConnectionInput } from './connection-validation';

type KrakenInput = Extract<BrokerConnectionInput, { provider: 'kraken' }>;
type KrakenPermissionReader = { privatePostGetApiKeyInfo(): Promise<unknown>; close?(): Promise<void> };

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([operation, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('VALIDATION_TIMEOUT')), timeoutMs);
  })]); } finally { if (timer) clearTimeout(timer); }
}

export async function validateKrakenLivePermissions(input: KrakenInput,
  createKraken: (input: KrakenInput) => KrakenPermissionReader = value =>
    createExchangeClient('kraken', { apiKey: value.apiKey, secret: value.secret, testnet: false }) as unknown as KrakenPermissionReader,
  timeoutMs = 10_000): Promise<void> {
  const client = createKraken(input);
  try {
    const raw = await withTimeout(client.privatePostGetApiKeyInfo(), timeoutMs);
    const value = raw && typeof raw === 'object' ? raw as { error?: unknown; result?: { permissions?: unknown; ip_allowlist?: unknown } } : null;
    if (!value || !Array.isArray(value.error) || value.error.length || !Array.isArray(value.result?.permissions) ||
        !Array.isArray(value.result?.ip_allowlist) || value.result.ip_allowlist.length === 0) throw new Error('KRAKEN_LIVE_PERMISSIONS_UNSAFE');
    const permissions = new Set(value.result.permissions as string[]);
    if (!permissions.has('modify-trades') || !permissions.has('close-trades') || permissions.has('withdraw-funds') ||
        permissions.has('add-funds') || permissions.has('earn-funds') || permissions.has('add-withdraw-address') || permissions.has('update-withdraw-address')) {
      throw new Error('KRAKEN_LIVE_PERMISSIONS_UNSAFE');
    }
  } finally { await client.close?.().catch(() => undefined); }
}
