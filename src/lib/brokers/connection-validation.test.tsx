import { describe, expect, it, vi } from 'vitest';
import { encryptedBrokerFields, validateBrokerConnection } from './connection-validation';

const binance = { provider: 'binance' as const, environment: 'testnet' as const, label: 'Testnet', apiKey: 'A'.repeat(20), secret: 'S'.repeat(20) };
const meta = { provider: 'metaapi' as const, environment: 'demo' as const, platform: 'mt5' as const,
  label: 'Démo MT5', accountId: 'account-1', token: 'T'.repeat(20), region: 'new-york' };

describe('read-only broker connection validation', () => {
  it('validates Binance Testnet with a read only call and closes the client', async () => {
    const fetchBalance = vi.fn().mockResolvedValue({ total: { USDT: 25, BTC: 0 } });
    const close = vi.fn().mockResolvedValue(undefined);
    const result = await validateBrokerConnection(binance, { createBinance: input => {
      expect(input.environment).toBe('testnet');
      return { fetchBalance, close };
    }, now: () => new Date('2026-10-14T12:00:00Z') });
    expect(result.verified).toEqual({ provider: 'binance', environment: 'testnet', platform: null, region: null,
      permissions: ['read'], ordersEnabled: false, verifiedAt: '2026-10-14T12:00:00.000Z' });
    expect(fetchBalance).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
  });

  it('fails closed on malformed provider balances', async () => {
    await expect(validateBrokerConnection(binance, { createBinance: () => ({ fetchBalance: async () => ({ total: { USDT: -1 } }) }) }))
      .rejects.toThrow('INVALID_BALANCE');
  });

  it('requires an actual MetaApi demo account and a fixed provider hostname', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ balance: 1000, equity: 1000, currency: 'USD', margin: 0,
      freeMargin: 1000, type: 'ACCOUNT_TRADE_MODE_DEMO' }), { status: 200 }));
    const result = await validateBrokerConnection(meta, { fetchImpl, now: () => new Date('2026-10-14T12:00:00Z') });
    expect(result.verified.ordersEnabled).toBe(false);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://mt-client-api-v1.new-york.agiliumtrade.ai/users/current/accounts/account-1/account-information');
    expect(options.headers).toEqual({ 'auth-token': meta.token });
  });

  it('rejects live MetaApi accounts and region based URL injection', async () => {
    const live = vi.fn().mockResolvedValue(new Response(JSON.stringify({ balance: 1, equity: 1, currency: 'USD', margin: 0,
      freeMargin: 1, type: 'ACCOUNT_TRADE_MODE_REAL' }), { status: 200 }));
    await expect(validateBrokerConnection(meta, { fetchImpl: live })).rejects.toThrow('DEMO_REQUIRED');
    await expect(validateBrokerConnection({ ...meta, region: 'x.example.com/path' }, { fetchImpl: live })).rejects.toThrow();
    expect(live).toHaveBeenCalledOnce();
  });

  it('keeps credentials out of the verification receipt', async () => {
    const result = await validateBrokerConnection(binance, { createBinance: () => ({ fetchBalance: async () => ({ total: {} }) }) });
    expect(JSON.stringify(result.verified)).not.toContain(binance.apiKey);
    expect(encryptedBrokerFields(result.input)).toEqual({ identifier: binance.apiKey, secret: binance.secret });
  });
});
