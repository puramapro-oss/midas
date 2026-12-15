import { describe, expect, it, vi } from 'vitest';
import { encryptedBrokerFields, validateBrokerConnection } from './connection-validation';
import { validateKrakenLivePermissions } from './live-connection-validation';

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
      getProvisioningStatus: vi.fn().mockResolvedValue({ id: meta.accountId, name: 'MIDAS-Vantage-MT4-RO',
        server: 'VantageMarkets-Live 6', platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'CONNECTED' }),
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
      getProvisioningStatus: async () => ({ id: meta.accountId, name: 'MIDAS-Vantage-MT4-RO',
        server: 'VantageMarkets-Live 6', platform: 'mt4' as const, state: 'DEPLOYED', connectionStatus: 'DISCONNECTED' }),
    }) })).rejects.toThrow('MetaApi account is not connected');
  });

  it('rejects MT5 for the Vantage mainnet contract before constructing a client', async () => {
    const createMetaApi = vi.fn();
    await expect(validateBrokerConnection({ ...meta, platform: 'mt5' }, { createMetaApi })).rejects.toThrow('MT4 only');
    expect(createMetaApi).not.toHaveBeenCalled();
  });

  for (const [field, value] of [['name', 'other'], ['server', 'VantageMarkets-Demo']] as const) {
    it(`rejects a Vantage mainnet provisioning identity with wrong ${field}`, async () => {
      await expect(validateBrokerConnection(meta, { createMetaApi: () => ({
        connect: async () => undefined, disconnect: async () => undefined,
        getAccountDetails: async () => ({ equity: 1000, balance: 950, currency: 'USD' }),
        getProvisioningStatus: async () => ({ id: meta.accountId, name: 'MIDAS-Vantage-MT4-RO',
          server: 'VantageMarkets-Live 6', platform: 'mt4' as const, state: 'DEPLOYED',
          connectionStatus: 'CONNECTED', [field]: value }),
      }) })).rejects.toThrow('identity mismatch');
    });
  }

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

  it('accepts Kraken live capability only with trade, close and IP restriction and no money movement', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    await expect(validateKrakenLivePermissions(kraken, () => ({ fetchBalance: vi.fn(), close,
      privatePostGetApiKeyInfo: vi.fn().mockResolvedValue({ error: [], result: {
        permissions: ['query-funds', 'query-open-orders-trades', 'modify-trades', 'close-trades'], ip_allowlist: ['192.0.2.1'],
      } }),
    }))).resolves.toBeUndefined();
    expect(close).toHaveBeenCalledOnce();
  });

  for (const [name, permissions, allowlist] of [
    ['withdrawal', ['modify-trades', 'close-trades', 'withdraw-funds'], ['192.0.2.1']],
    ['earn allocations', ['modify-trades', 'close-trades', 'earn-funds'], ['192.0.2.1']],
    ['missing close', ['modify-trades'], ['192.0.2.1']],
    ['no IP restriction', ['modify-trades', 'close-trades'], []],
  ] as const) it(`rejects unsafe Kraken live capability: ${name}`, async () => {
    await expect(validateKrakenLivePermissions(kraken, () => ({ fetchBalance: vi.fn(),
      privatePostGetApiKeyInfo: vi.fn().mockResolvedValue({ error: [], result: { permissions, ip_allowlist: allowlist } }),
    }))).rejects.toThrow('KRAKEN_LIVE_PERMISSIONS_UNSAFE');
  });
});
