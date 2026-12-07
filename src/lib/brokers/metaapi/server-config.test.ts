import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

const { registerHooks } = nodeModule as unknown as { registerHooks(options: {
  resolve(specifier: string, context: unknown, next: (specifier: string, context: unknown) => unknown): unknown;
}): { deregister(): void } };
const hooks = registerHooks({ resolve(specifier, context, next) {
  return specifier === 'server-only' ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(specifier, context);
} });
process.on('exit', () => hooks.deregister());
const { assertVantageMetaApiIdentity, assertVantageMetaApiTradingAccount,
  createVantageMetaApiReadonlyConnector } = await import('./server-config.ts');

const environment = { METAAPI_TOKEN: 'synthetic-token-00000000', METAAPI_ACCOUNT_ID: 'synthetic-account',
  METAAPI_REGION: 'london', LIVE_TRADING_ENABLED: 'false' };

test('configuration MetaApi serveur refuse activation live et secrets incomplets', () => {
  assert.throws(() => createVantageMetaApiReadonlyConnector('user', {}, { ...environment, LIVE_TRADING_ENABLED: 'true' }), /remain false/);
  assert.throws(() => createVantageMetaApiReadonlyConnector('user', {}, { ...environment, METAAPI_TOKEN: undefined }), /METAAPI_TOKEN/);
  assert.throws(() => createVantageMetaApiReadonlyConnector('user', {}, { ...environment, METAAPI_REGION: '../unsafe' }), /METAAPI_REGION/);
});

test('identité Vantage MetaApi exacte et connectée seulement', () => {
  assert.doesNotThrow(() => assertVantageMetaApiIdentity({ name: 'MIDAS-Vantage-MT4-RO',
    server: 'VantageMarkets-Live 6', platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'CONNECTED' }));
  assert.throws(() => assertVantageMetaApiIdentity({ name: 'other', server: 'VantageMarkets-Live 6',
    platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'CONNECTED' }), /identity mismatch/);
  assert.throws(() => assertVantageMetaApiIdentity({ name: 'MIDAS-Vantage-MT4-RO', server: 'VantageMarkets-Live 6',
    platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'DISCONNECTED' }), /not connected/);
});

test('droits réels confirmés uniquement par le compte Vantage MT4 attendu', () => {
  const account = { balance: 1000, equity: 1000, credit: 0, margin: 0, freeMargin: 1000, currency: 'USD',
    server: 'VantageMarkets-Live 6', platform: 'mt4' as const, type: 'ACCOUNT_TRADE_MODE_REAL',
    tradeAllowed: true, investorMode: false };
  assert.doesNotThrow(() => assertVantageMetaApiTradingAccount(account));
  for (const invalid of [{ tradeAllowed: false }, { investorMode: true }, { platform: 'mt5' as const },
    { server: 'other' }, { type: 'ACCOUNT_TRADE_MODE_DEMO' }]) {
    assert.throws(() => assertVantageMetaApiTradingAccount({ ...account, ...invalid }), /MetaApi/);
  }
});
