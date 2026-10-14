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
const { assertVantageMetaApiIdentity, createVantageMetaApiReadonlyConnector } = await import('./server-config.ts');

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
