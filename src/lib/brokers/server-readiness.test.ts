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
const { getBrokerReadiness, probeBinanceReadonly, probeKrakenReadonly, probeMetaApiReadonly } = await import('./server-readiness.ts');
type TestKrakenClient = Pick<Exchange, 'fetchBalance' | 'fetchOpenOrders' | 'fetchClosedOrders' | 'close'> & {
  privatePostGetApiKeyInfo(): Promise<unknown>;
};

const metaEnvironment = {
  METAAPI_TOKEN: 'synthetic-token-00000000',
  METAAPI_ACCOUNT_ID: 'synthetic-account',
  METAAPI_REGION: 'london',
  LIVE_TRADING_ENABLED: 'false',
};

function metaFetch(input: string | URL | Request): Promise<Response> {
  const url = String(input);
  if (url.endsWith('/account-information')) {
    return Promise.resolve(Response.json({ balance: 100, equity: 101, credit: 0, currency: 'USD', margin: 1, freeMargin: 100,
      server: 'VantageMarkets-Live 6', platform: 'mt4', type: 'ACCOUNT_TRADE_MODE_REAL',
      tradeAllowed: true, investorMode: false }));
  }
  if (url.endsWith('/positions')) return Promise.resolve(Response.json([]));
  if (url.includes('/history-deals/time/')) return Promise.resolve(Response.json([]));
  if (url.endsWith('/symbols/EURUSD/current-price')) {
    return Promise.resolve(Response.json({ symbol: 'EURUSD', bid: 1.08, ask: 1.0802, time: new Date().toISOString() }));
  }
  if (url.endsWith('/users/current/accounts/synthetic-account')) {
    return Promise.resolve(Response.json({ id: 'synthetic-account', name: 'MIDAS-Vantage-MT4-RO',
      server: 'VantageMarkets-Live 6', platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'CONNECTED' }));
  }
  return Promise.resolve(Response.json({}, { status: 404 }));
}

test('MetaApi readiness uses authenticated GETs and returns no account values', async () => {
  const result = await probeMetaApiReadonly(metaEnvironment, metaFetch as typeof fetch);
  assert.equal(result.status, 'up');
  assert.deepEqual(result.checks, ['account_server', 'provisioning_identity', 'positions', 'history', 'eurusd_quote']);
  assert.deepEqual(result.permissions, { trading: 'enabled', funding: 'unknown', withdrawals: 'unknown' });
  assert.equal(JSON.stringify(result).includes('synthetic-account'), false);
  assert.equal(JSON.stringify(result).includes('101'), false);
});

test('MetaApi readiness accepts a least-privilege token denied by provisioning after client identity checks', async () => {
  const restrictedFetch = (input: string | URL | Request): Promise<Response> => {
    const url = String(input);
    if (url.includes('mt-provisioning-api')) return Promise.resolve(Response.json({}, { status: 403 }));
    return metaFetch(input);
  };
  const result = await probeMetaApiReadonly(metaEnvironment, restrictedFetch as typeof fetch);
  assert.equal(result.status, 'up');
  assert.deepEqual(result.checks,
    ['account_server', 'provisioning_scope_denied', 'positions', 'history', 'eurusd_quote']);
});

test('MetaApi readiness rejects a restricted token when the client account targets another server', async () => {
  const wrongServerFetch = (input: string | URL | Request): Promise<Response> => {
    const url = String(input);
    if (url.endsWith('/account-information')) return Promise.resolve(Response.json({ balance: 100, equity: 101, credit: 0,
      currency: 'USD', margin: 1, freeMargin: 100, server: 'Other-Broker', platform: 'mt4',
      type: 'ACCOUNT_TRADE_MODE_REAL', tradeAllowed: true, investorMode: false }));
    if (url.includes('mt-provisioning-api')) return Promise.resolve(Response.json({}, { status: 403 }));
    return metaFetch(input);
  };
  const result = await probeMetaApiReadonly(metaEnvironment, wrongServerFetch as typeof fetch);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'provider_rejected');
});

test('MetaApi readiness stays fail-closed when the authenticated account cannot trade', async () => {
  for (const denied of [{ tradeAllowed: false }, { investorMode: true }, { tradeAllowed: undefined }]) {
    const deniedFetch = (input: string | URL | Request): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/account-information')) return Promise.resolve(Response.json({
        balance: 100, equity: 101, credit: 0, currency: 'USD', margin: 1, freeMargin: 100,
        server: 'VantageMarkets-Live 6', platform: 'mt4', type: 'ACCOUNT_TRADE_MODE_REAL',
        tradeAllowed: true, investorMode: false, ...denied,
      }));
      return metaFetch(input);
    };
    const result = await probeMetaApiReadonly(metaEnvironment, deniedFetch as typeof fetch);
    assert.equal(result.status, 'down');
    assert.equal(result.reason, 'provider_rejected');
    assert.equal(result.failedCheck, 'account_server');
  }
});

test('MetaApi readiness rejects provisioning failures other than an explicit forbidden scope', async () => {
  const rejectedFetch = (input: string | URL | Request): Promise<Response> => String(input).includes('mt-provisioning-api')
    ? Promise.resolve(Response.json({}, { status: 401 })) : metaFetch(input);
  const result = await probeMetaApiReadonly(metaEnvironment, rejectedFetch as typeof fetch);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'provider_rejected');
});

test('MetaApi readiness exposes provider throttling without retrying through Retry-After', async () => {
  let calls = 0;
  const throttledFetch = (): Promise<Response> => {
    calls += 1;
    return Promise.resolve(Response.json({}, { status: 429, headers: { 'Retry-After': '120' } }));
  };
  const result = await probeMetaApiReadonly(metaEnvironment, throttledFetch as typeof fetch);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'provider_rate_limited');
  assert.equal(result.httpStatus, 429);
  assert.equal(calls, 1);
});

test('MetaApi readiness distinguishes a transport failure from a provider rejection', async () => {
  let calls = 0;
  const offlineFetch = (): Promise<Response> => {
    calls += 1;
    return Promise.reject(new TypeError('synthetic network failure'));
  };
  const result = await probeMetaApiReadonly(metaEnvironment, offlineFetch as typeof fetch);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'provider_connection_failed');
  assert.equal(result.httpStatus, 0);
  assert.equal(calls, 1);
});

test('MetaApi readiness fails closed when live trading is enabled', async () => {
  const result = await probeMetaApiReadonly({ ...metaEnvironment, LIVE_TRADING_ENABLED: 'true' }, metaFetch as typeof fetch);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'invalid_configuration');
  assert.equal(result.evidence, 'none');
});

test('MetaApi stale quote remains down but retains successful authentication evidence', async () => {
  const result = await probeMetaApiReadonly(metaEnvironment, ((input: string | URL | Request) =>
    String(input).endsWith('/current-price') ? Promise.resolve(Response.json({ symbol: 'EURUSD', bid: 1.08,
      ask: 1.0802, time: new Date(Date.now() - 600000).toISOString() })) : metaFetch(input)) as typeof fetch);
  assert.equal(result.status, 'down'); assert.equal(result.reason, 'market_quote_stale');
  assert.equal(result.failedCheck, 'eurusd_quote');
  assert.deepEqual(result.checks, ['account_server', 'provisioning_identity', 'positions', 'history']);
  assert.equal(JSON.stringify(result).includes('synthetic-token'), false);
});

test('MetaApi readiness reports invalid server configuration without throwing', async () => {
  const result = await probeMetaApiReadonly({ ...metaEnvironment, METAAPI_REGION: '../unsafe' }, metaFetch as typeof fetch);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'invalid_configuration');
});

test('operational readiness retires MetaApi before any provider call', async () => {
  const result = await getBrokerReadiness({ LIVE_TRADING_ENABLED: 'false' });
  assert.equal(result.providers.metaapi.status, 'disabled');
  assert.equal(result.providers.metaapi.reason, 'provider_disabled');
  assert.equal(result.liveTradingEnabled, false);
  assert.equal(result.success, false);
  assert.equal(result.mode, 'read_only');
});

test('readiness reports missing variable names without values', async () => {
  const result = await probeMetaApiReadonly({ LIVE_TRADING_ENABLED: 'false' }, metaFetch as typeof fetch);
  assert.equal(result.status, 'not_configured');
  assert.deepEqual(result.missing, ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID', 'METAAPI_REGION']);
});

test('Binance is disabled without constructing a client even when legacy credentials exist', async () => {
  let constructed = false;
  const result = await probeBinanceReadonly({ BINANCE_API_KEY: 'legacy', BINANCE_API_SECRET: 'legacy' }, () => {
    constructed = true;
    throw new Error('must not construct');
  });
  assert.equal(constructed, false);
  assert.equal(result.status, 'disabled');
  assert.equal(result.reason, 'provider_disabled');
  assert.deepEqual(result.permissions, { trading: 'disabled', funding: 'disabled', withdrawals: 'disabled' });
});

test('Kraken readiness authenticates with read-only account and order-list calls only', async () => {
  const calls: string[] = [];
  const factory = (options: { apiKey: string; secret: string; testnet: false }) => {
    assert.equal(options.testnet, false);
    return {
      privatePostGetApiKeyInfo: async () => { calls.push('privatePostGetApiKeyInfo'); return {
        error: [], result: {
          apiKey: 'must-never-leave-the-probe',
          permissions: ['query-funds', 'query-open-trades', 'query-closed-trades', 'modify-trades', 'close-trades'],
          ip_allowlist: ['192.0.2.1/32'],
        },
      }; },
      fetchBalance: async () => { calls.push('fetchBalance'); return { total: { USD: 0 } }; },
      fetchOpenOrders: async () => { calls.push('fetchOpenOrders'); return []; },
      fetchClosedOrders: async () => { calls.push('fetchClosedOrders'); return []; },
      close: async () => { calls.push('close'); },
    } as unknown as TestKrakenClient;
  };
  const result = await probeKrakenReadonly({
    KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'false',
  }, factory);
  assert.equal(result.status, 'up');
  assert.equal(result.evidence, 'authenticated_read_only_request');
  assert.deepEqual(result.checks, ['api_key_info', 'account', 'open_orders', 'closed_orders']);
  assert.deepEqual(result.permissions, { trading: 'enabled', funding: 'disabled', withdrawals: 'disabled' });
  assert.equal(result.networkRestriction, 'restricted');
  assert.equal(JSON.stringify(result).includes('must-never-leave-the-probe'), false);
  assert.equal(JSON.stringify(result).includes('192.0.2.1'), false);
  assert.deepEqual(calls, ['privatePostGetApiKeyInfo', 'fetchBalance', 'fetchOpenOrders', 'fetchClosedOrders', 'close']);
});

test('Kraken readiness accepts an authenticated empty balance', async () => {
  const factory = () => ({
    privatePostGetApiKeyInfo: async () => ({ error: [], result: {
      permissions: ['query-funds', 'query-open-trades', 'query-closed-trades'], ip_allowlist: [],
    } }),
    fetchBalance: async () => ({ total: {} }),
    fetchOpenOrders: async () => [], fetchClosedOrders: async () => [], close: async () => undefined,
  }) as unknown as TestKrakenClient;
  const result = await probeKrakenReadonly({
    KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'false',
  }, factory);
  assert.equal(result.status, 'up');
  assert.deepEqual(result.checks, ['api_key_info', 'account', 'open_orders', 'closed_orders']);
  assert.deepEqual(result.permissions, { trading: 'disabled', funding: 'disabled', withdrawals: 'disabled' });
  assert.equal(result.networkRestriction, 'unrestricted');
});

for (const permission of ['modify-trades', 'close-trades']) {
  test(`Kraken readiness reports a partial trading capability for ${permission}`, async () => {
    const factory = () => ({
      privatePostGetApiKeyInfo: async () => ({ error: [], result: {
        permissions: ['query-funds', 'query-open-trades', 'query-closed-trades', permission],
        ip_allowlist: ['192.0.2.1/32'],
      } }),
      fetchBalance: async () => ({ total: {} }),
      fetchOpenOrders: async () => [], fetchClosedOrders: async () => [], close: async () => undefined,
    }) as unknown as TestKrakenClient;
    const result = await probeKrakenReadonly({
      KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'false',
    }, factory);
    assert.equal(result.status, 'up');
    assert.equal(result.evidence, 'authenticated_read_only_request');
    assert.deepEqual(result.permissions, { trading: 'unknown', funding: 'disabled', withdrawals: 'disabled' });
  });
}

test('Kraken readiness rejects missing or malformed balance shapes', async () => {
  for (const balance of [{}, { total: { USD: Number.NaN } }, []]) {
    const factory = () => ({
      privatePostGetApiKeyInfo: async () => ({ error: [], result: { permissions: [], ip_allowlist: [] } }),
      fetchBalance: async () => balance,
      fetchOpenOrders: async () => [], fetchClosedOrders: async () => [], close: async () => undefined,
    }) as unknown as TestKrakenClient;
    const result = await probeKrakenReadonly({
      KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'false',
    }, factory);
    assert.equal(result.status, 'down');
    assert.equal(result.reason, 'provider_rejected');
  }
});

test('Kraken readiness fails closed for missing configuration, live mode, and provider rejection', async () => {
  const missing = await probeKrakenReadonly({ LIVE_TRADING_ENABLED: 'false' });
  assert.equal(missing.status, 'not_configured');
  assert.deepEqual(missing.missing, ['KRAKEN_API_KEY', 'KRAKEN_API_SECRET']);

  const factory = () => ({
    privatePostGetApiKeyInfo: async () => ({ error: [], result: { permissions: [], ip_allowlist: [] } }),
    fetchBalance: async () => { throw new Error('synthetic rejection'); },
    fetchOpenOrders: async () => [], fetchClosedOrders: async () => [], close: async () => undefined,
  }) as unknown as TestKrakenClient;
  const environment = {
    KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'true',
  };
  assert.equal((await probeKrakenReadonly(environment, factory)).reason, 'invalid_configuration');
  assert.equal((await probeKrakenReadonly({ ...environment, LIVE_TRADING_ENABLED: 'false' }, factory)).reason, 'provider_rejected');
});

for (const [permission, withdrawals] of [
  ['withdraw-funds', 'enabled'], ['add-funds', 'disabled'], ['earn-funds', 'disabled'],
] as const) {
  test(`Kraken readiness rejects the financial permission ${permission}`, async () => {
    const factory = () => ({
      privatePostGetApiKeyInfo: async () => ({ error: [], result: {
        apiKey: 'must-never-leave-the-probe', permissions: ['modify-trades', 'close-trades', permission],
        ip_allowlist: ['192.0.2.1/32'],
      } }),
      fetchBalance: async () => ({ total: {} }),
      fetchOpenOrders: async () => [], fetchClosedOrders: async () => [], close: async () => undefined,
    }) as unknown as TestKrakenClient;
    const result = await probeKrakenReadonly({
      KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'false',
    }, factory);
    assert.equal(result.status, 'down');
    assert.equal(result.reason, 'unsafe_permissions');
    assert.deepEqual(result.permissions, { trading: 'enabled', funding: 'enabled', withdrawals });
    assert.equal(JSON.stringify(result).includes('must-never-leave-the-probe'), false);
  });
}

test('Kraken readiness rejects an incomplete API-key-info receipt', async () => {
  const factory = () => ({
    privatePostGetApiKeyInfo: async () => ({ error: [], result: { permissions: ['query-funds'] } }),
    fetchBalance: async () => ({ total: {} }),
    fetchOpenOrders: async () => [], fetchClosedOrders: async () => [], close: async () => undefined,
  }) as unknown as TestKrakenClient;
  const result = await probeKrakenReadonly({
    KRAKEN_API_KEY: 'synthetic-api-key', KRAKEN_API_SECRET: 'synthetic-api-secret', LIVE_TRADING_ENABLED: 'false',
  }, factory);
  assert.equal(result.status, 'down');
  assert.equal(result.reason, 'provider_rejected');
});
