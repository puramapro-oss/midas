import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as nodeModule from 'node:module';
import type { Exchange } from 'ccxt';

const { registerHooks } = nodeModule as unknown as { registerHooks(options: {
  resolve(specifier: string, context: unknown, next: (specifier: string, context: unknown) => unknown): unknown;
}): { deregister(): void } };
const hooks = registerHooks({ resolve(specifier, context, next) {
  return specifier === 'server-only' ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(specifier, context);
} });
process.on('exit', () => hooks.deregister());
const { probeBinanceReadonly, probeKrakenReadonly, probeMetaApiReadonly } = await import('./server-readiness.ts');

const metaEnvironment = {
  METAAPI_TOKEN: 'synthetic-token-00000000',
  METAAPI_ACCOUNT_ID: 'synthetic-account',
  METAAPI_REGION: 'london',
  LIVE_TRADING_ENABLED: 'false',
};

function metaFetch(input: string | URL | Request): Promise<Response> {
  const url = String(input);
  if (url.endsWith('/account-information')) {
    return Promise.resolve(Response.json({ balance: 100, equity: 101, currency: 'USD', margin: 1, freeMargin: 100 }));
  }
  if (url.endsWith('/positions')) return Promise.resolve(Response.json([]));
  if (url.endsWith('/users/current/accounts/synthetic-account')) {
    return Promise.resolve(Response.json({ id: 'synthetic-account', name: 'MIDAS-Vantage-MT4-RO',
      server: 'VantageMarkets-Live 6', platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'CONNECTED' }));
  }
  return Promise.resolve(Response.json({}, { status: 404 }));
}

test('MetaApi readiness uses authenticated GETs and returns no account values', async () => {
  const result = await probeMetaApiReadonly(metaEnvironment, metaFetch as typeof fetch);
  assert.equal(result.status, 'up');
  assert.deepEqual(result.checks, ['account', 'provisioning_identity', 'positions']);
  assert.equal(JSON.stringify(result).includes('synthetic-account'), false);
  assert.equal(JSON.stringify(result).includes('101'), false);
});

test('MetaApi readiness fails closed when live trading is enabled', async () => {
  const result = await probeMetaApiReadonly({ ...metaEnvironment, LIVE_TRADING_ENABLED: 'true' }, metaFetch as typeof fetch);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'invalid_configuration');
  assert.equal(result.evidence, 'none');
});

test('MetaApi readiness reports invalid server configuration without throwing', async () => {
  const result = await probeMetaApiReadonly({ ...metaEnvironment, METAAPI_REGION: '../unsafe' }, metaFetch as typeof fetch);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'invalid_configuration');
});

test('readiness reports missing variable names without values', async () => {
  const result = await probeMetaApiReadonly({ LIVE_TRADING_ENABLED: 'false' }, metaFetch as typeof fetch);
  assert.equal(result.status, 'not_configured');
  assert.deepEqual(result.missing, ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID', 'METAAPI_REGION']);
});

test('Binance production readiness rejects trading or withdrawal permissions', async () => {
  const factory = () => ({
    fetchBalance: async () => ({ info: { canTrade: true, canWithdraw: false } }),
    close: async () => undefined,
  }) as unknown as Pick<Exchange, 'fetchBalance' | 'close'>;
  const result = await probeBinanceReadonly({ BINANCE_API_KEY: 'synthetic-api-key',
    BINANCE_API_SECRET: 'synthetic-api-secret', BINANCE_TESTNET: 'false', LIVE_TRADING_ENABLED: 'false' }, factory);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'unsafe_permissions');
  assert.deepEqual(result.permissions, { trading: 'enabled', withdrawals: 'disabled' });
});

test('Binance read-only account GET can pass with minimal production permissions', async () => {
  const factory = () => ({
    fetchBalance: async () => ({ info: { canTrade: false, canWithdraw: false } }),
    close: async () => undefined,
  }) as unknown as Pick<Exchange, 'fetchBalance' | 'close'>;
  const result = await probeBinanceReadonly({ BINANCE_API_KEY: 'synthetic-api-key',
    BINANCE_API_SECRET: 'synthetic-api-secret', BINANCE_TESTNET: 'false', LIVE_TRADING_ENABLED: 'false' }, factory);
  assert.equal(result.status, 'up');
  assert.equal(result.target, 'production');
  assert.deepEqual(result.checks, ['account']);
});

test('Binance client setup and cleanup failures are reported without throwing', async () => {
  const environment = { BINANCE_API_KEY: 'synthetic-api-key', BINANCE_API_SECRET: 'synthetic-api-secret',
    BINANCE_TESTNET: 'true', LIVE_TRADING_ENABLED: 'false' };
  const setup = await probeBinanceReadonly(environment, () => { throw new Error('synthetic setup failure'); });
  assert.equal(setup.status, 'down');
  assert.equal(setup.reason, 'invalid_configuration');
  assert.equal(setup.evidence, 'none');

  const cleanup = await probeBinanceReadonly(environment, () => ({
    fetchBalance: async () => ({ info: { canTrade: false, canWithdraw: false } }),
    close: async () => { throw new Error('synthetic cleanup failure'); },
  }) as unknown as Pick<Exchange, 'fetchBalance' | 'close'>);
  assert.equal(cleanup.status, 'down');
  assert.equal(cleanup.reason, 'provider_rejected');
});

test('Kraken readiness authenticates with read-only account and order-list calls only', async () => {
  const calls: string[] = [];
  const factory = (options: { apiKey: string; secret: string; testnet: false }) => {
    assert.equal(options.testnet, false);
    return {
      fetchBalance: async () => { calls.push('fetchBalance'); return { total: {} }; },
      fetchOpenOrders: async () => { calls.push('fetchOpenOrders'); return []; },
      fetchClosedOrders: async () => { calls.push('fetchClosedOrders'); return []; },
      close: async () => { calls.push('close'); },
    } as unknown as Pick<Exchange, 'fetchBalance' | 'fetchOpenOrders' | 'fetchClosedOrders' | 'close'>;
  };
  const result = await probeKrakenReadonly({
    KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'false',
  }, factory);
  assert.equal(result.status, 'up');
  assert.deepEqual(result.checks, ['account', 'open_orders', 'closed_orders']);
  assert.deepEqual(result.permissions, { trading: 'unknown', withdrawals: 'unknown' });
  assert.deepEqual(calls, ['fetchBalance', 'fetchOpenOrders', 'fetchClosedOrders', 'close']);
});

test('Kraken readiness fails closed for missing configuration, live mode, and provider rejection', async () => {
  const missing = await probeKrakenReadonly({ LIVE_TRADING_ENABLED: 'false' });
  assert.equal(missing.status, 'not_configured');
  assert.deepEqual(missing.missing, ['KRAKEN_API_KEY', 'KRAKEN_API_SECRET']);

  const factory = () => ({
    fetchBalance: async () => { throw new Error('synthetic rejection'); },
    fetchOpenOrders: async () => [], fetchClosedOrders: async () => [], close: async () => undefined,
  }) as unknown as Pick<Exchange, 'fetchBalance' | 'fetchOpenOrders' | 'fetchClosedOrders' | 'close'>;
  const environment = {
    KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'true',
  };
  assert.equal((await probeKrakenReadonly(environment, factory)).reason, 'invalid_configuration');
  assert.equal((await probeKrakenReadonly({ ...environment, LIVE_TRADING_ENABLED: 'false' }, factory)).reason, 'provider_rejected');
});
