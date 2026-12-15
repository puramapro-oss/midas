import { describe, expect, it } from 'vitest';
import { MetaApiConnector } from './metaapi/connector';
import { brokerConnectionSchema, validateBrokerConnection } from './connection-validation';

const input = { provider: 'metaapi', environment: 'mainnet_readonly', platform: 'mt4', label: 'Scoped reader',
  accountId: 'synthetic-account', token: 'T'.repeat(3000), region: 'london' };
const account = { equity: 1000, balance: 950, credit: 0, margin: 0, freeMargin: 1000, currency: 'USD',
  server: 'VantageMarkets-Live 6', platform: 'mt4', type: 'ACCOUNT_TRADE_MODE_REAL' };

function scenario(body: unknown = account, managementStatus = 403, accountStatus = 200) {
  const calls: string[] = [];
  const createMetaApi = () => new MetaApiConnector(input, { userId: 'synthetic-owner', fetchImpl: async (url, options) => {
    expect(options?.method ?? 'GET').toBe('GET');
    const path = new URL(String(url)).pathname;
    expect(path).toContain('/accounts/synthetic-account');
    calls.push(path);
    return Response.json(path.endsWith('/account-information') ? body : {}, {
      status: path.endsWith('/account-information') ? accountStatus : managementStatus,
    });
  } });
  return { calls, createMetaApi };
}

describe('MetaApi scoped client token', () => {
  it('uses the connector token bound instead of rejecting legitimate scoped JWT sizes', () => {
    expect(brokerConnectionSchema.safeParse(input).success).toBe(true);
    expect(brokerConnectionSchema.safeParse({ ...input, token: 'T'.repeat(4097) }).success).toBe(false);
  });

  it('confirms only read access when terminal identity succeeds and management scope is denied', async () => {
    const run = scenario();
    const result = await validateBrokerConnection(input, run);
    expect(result.verified.permissions).toEqual(['read']);
    expect(result.verified.ordersEnabled).toBe(false);
    expect(JSON.stringify(result.verified)).not.toContain(input.token);
    expect(run.calls.some(path => path.endsWith('/account-information'))).toBe(true);
    expect(run.calls.every(path => !path.endsWith('/trade') && !path.endsWith('/calculate-margin'))).toBe(true);
  });

  it('does not require management permission for a short scoped token either', async () => {
    await expect(validateBrokerConnection({ ...input, token: 'T'.repeat(20) }, scenario()))
      .resolves.toMatchObject({ verified: { permissions: ['read'], ordersEnabled: false } });
  });

  it('does not treat an arbitrary exception carrying status 403 as provider evidence', async () => {
    await expect(validateBrokerConnection(input, { createMetaApi: () => ({
      connect: async () => undefined, disconnect: async () => undefined,
      getAccountDetails: async () => account,
      getProvisioningStatus: async () => { throw Object.assign(new Error('untrusted failure'), { status: 403 }); },
    }) })).rejects.toThrow('untrusted failure');
  });

  for (const [name, body] of [
    ['missing platform', { ...account, platform: undefined }],
    ['wrong platform', { ...account, platform: 'mt5' }],
    ['wrong server', { ...account, server: 'VantageMarkets-Demo' }],
    ['missing server', { ...account, server: undefined }],
    ['wrong account type', { ...account, type: 'ACCOUNT_TRADE_MODE_DEMO' }],
    ['missing type', { ...account, type: undefined }],
    ['malformed account', { ...account, equity: '1000' }],
  ]) it(`rejects ${name} despite management 403`, async () => {
    await expect(validateBrokerConnection(input, scenario(body))).rejects.toThrow();
  });

  it('does not accept management 401 as a missing management scope', async () => {
    await expect(validateBrokerConnection(input, scenario(account, 401))).rejects.toThrow();
  });

  for (const status of [401, 403]) it(`rejects terminal account HTTP ${status}`, async () => {
    const run = scenario(account, 403, status);
    await expect(validateBrokerConnection(input, run)).rejects.toThrow();
    expect(run.calls).toHaveLength(1);
  });
});
