import { describe, expect, it, vi } from 'vitest';
import { encryptedBrokerFields, validateBrokerConnection } from './connection-validation';

const kraken = { provider: 'kraken' as const, environment: 'mainnet_readonly' as const, label: 'Kraken lecture seule', apiKey: 'A'.repeat(20), secret: 'S'.repeat(20) };
const binance = { provider: 'binance' as const, environment: 'mainnet_readonly' as const, label: 'Ancien Binance', apiKey: 'A'.repeat(20), secret: 'S'.repeat(20) };
const meta = { provider: 'metaapi' as const, environment: 'mainnet_readonly' as const, platform: 'mt4' as const,
  label: 'Vantage lecture seule', accountId: 'account-1', token: 'T'.repeat(20), region: 'london' };

describe('read-only broker connection validation', () => {
  it('validates Kraken with a read-only call and closes the client', async () => {
    const fetchBalance = vi.fn().mockResolvedValue({ total: { USDT: 25, BTC: 0 } });
    const close = vi.fn().mockResolvedValue(undefined);
    const result = await validateBrokerConnection(kraken, { createKraken: input => {
      expect(input.environment).toBe('mainnet_readonly');
      return { fetchBalance, close };
    }, now: () => new Date('2026-10-14T12:00:00Z') });
    expect(result.verified).toEqual({ provider: 'kraken', environment: 'mainnet_readonly', platform: null, region: null,
      permissions: ['read'], ordersEnabled: false, verifiedAt: '2026-10-14T12:00:00.000Z' });
    expect(fetchBalance).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
  });

  it('fails closed on malformed provider balances', async () => {
    await expect(validateBrokerConnection(kraken, { createKraken: () => ({ fetchBalance: async () => ({ total: { USD: -1 } }) }) }))
      .rejects.toThrow('INVALID_BALANCE');
  });

  it('validates MetaApi account identity and connectivity with read-only calls', async () => {
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const result = await validateBrokerConnection(meta, { createMetaApi: () => ({
      connect: vi.fn().mockResolvedValue(undefined), disconnect,
      getAccountDetails: vi.fn().mockResolvedValue({ equity: 1000, balance: 950, currency: 'USD' }),
      getProvisioningStatus: vi.fn().mockResolvedValue({ id: meta.accountId, platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'CONNECTED' }),
    }), now: () => new Date('2026-10-15T12:00:00Z') });
    expect(result.verified).toEqual({ provider: 'metaapi', environment: 'mainnet_readonly', platform: 'mt4', region: 'london',
      permissions: ['read'], ordersEnabled: false, verifiedAt: '2026-10-15T12:00:00.000Z' });
    expect(disconnect).toHaveBeenCalledOnce();
    expect(encryptedBrokerFields(result.input)).toEqual({ identifier: meta.accountId, secret: meta.token });
  });

  it('rejects a MetaApi account which is not deployed and connected', async () => {
    await expect(validateBrokerConnection(meta, { createMetaApi: () => ({
      connect: async () => undefined, disconnect: async () => undefined,
      getAccountDetails: async () => ({ equity: 1000, balance: 950, currency: 'USD' }),
      getProvisioningStatus: async () => ({ id: meta.accountId, platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'DISCONNECTED' }),
    }) })).rejects.toThrow('METAAPI_ACCOUNT_NOT_CONNECTED');
  });

  it('rejects new Binance connections before constructing any exchange client', async () => {
    const createKraken = vi.fn();
    await expect(validateBrokerConnection(binance, { createKraken })).rejects.toThrow();
    expect(createKraken).not.toHaveBeenCalled();
  });

  it('keeps credentials out of the verification receipt', async () => {
    const result = await validateBrokerConnection(kraken, { createKraken: () => ({ fetchBalance: async () => ({ total: {} }) }) });
    expect(JSON.stringify(result.verified)).not.toContain(kraken.apiKey);
    expect(encryptedBrokerFields(result.input)).toEqual({ identifier: kraken.apiKey, secret: kraken.secret });
  });
});
