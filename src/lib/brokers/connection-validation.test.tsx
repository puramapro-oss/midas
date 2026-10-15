import { describe, expect, it, vi } from 'vitest';
import { encryptedBrokerFields, validateBrokerConnection } from './connection-validation';

const kraken = { provider: 'kraken' as const, environment: 'mainnet_readonly' as const, label: 'Kraken lecture seule', apiKey: 'A'.repeat(20), secret: 'S'.repeat(20) };
const binance = { provider: 'binance' as const, environment: 'mainnet_readonly' as const, label: 'Ancien Binance', apiKey: 'A'.repeat(20), secret: 'S'.repeat(20) };
const meta = { provider: 'metaapi' as const, environment: 'demo' as const, platform: 'mt5' as const,
  label: 'Démo MT5', accountId: 'account-1', token: 'T'.repeat(20), region: 'new-york' };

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

  it('rejects MetaApi tokens from the browser-facing connection contract', async () => {
    await expect(validateBrokerConnection(meta)).rejects.toThrow();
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
