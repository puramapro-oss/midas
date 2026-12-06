import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import ccxt from 'ccxt';

const balance = { free: { USDT: 50 }, used: { USDT: 10 }, total: { USDT: 60 } };
let readBalance: () => Promise<unknown> = async () => balance;
let readTicker: (symbol: string) => Promise<unknown> = async symbol => ({ symbol, bid: 99, ask: 101, last: 100, timestamp: Date.now() });
let factories = 0;
mock.module('@/lib/exchange/ccxt-client', { namedExports: { createExchangeClient: (_exchange: string, options: { testnet: boolean }) => {
  assert.equal(options.testnet, true); factories++;
  return { fetchBalance: () => readBalance(), fetchTicker: (symbol: string) => readTicker(symbol),
    createOrder: () => { throw Error('Real orders forbidden'); } };
} } });
const { BinanceConnector } = await import('./connector.ts');
const credentials = { apiKey: 'synthetic-api-key', secret: 'synthetic-api-secret', testnet: true };
const build = (timeoutMs = 100) => new BinanceConnector(credentials, { userId: 'synthetic-user', timeoutMs });

test('Binance réel: testnet obligatoire et budget fini', () => {
  assert.throws(() => new BinanceConnector({ ...credentials, testnet: false }, { userId: 'synthetic-user' }));
  for (const timeoutMs of [0, -1, Infinity, NaN, 30_001]) assert.throws(() => build(timeoutMs));
});
test('balances malformées refusées avant validation des credentials', async () => {
  for (const body of [{}, { ...balance, total: { USDT: NaN } }, { ...balance, used: { USDT: -1 } }]) {
    readBalance = async () => body; const connector = build();
    await assert.rejects(connector.connect()); assert.equal(connector.isConnected(), false);
  }
  readBalance = async () => balance;
});
test('pas de faux equity USD; marché conserve symbole et temps fournisseur', async () => {
  const time = Date.now() - 1000; readTicker = async symbol => ({ symbol, bid: 99, ask: 101, last: 100, timestamp: time });
  const connector = build(); await connector.connect();
  await assert.rejects(connector.getAccountSnapshot(), /valuation currency/);
  assert.deepEqual(await connector.getMarketSnapshot('BTC/USDT'), { symbol: 'BTC/USDT', bid: 99, ask: 101, last: 100, timestamp: time });
});
test('prix malformés, périmés et mauvais symbole refusés', async () => {
  const connector = build(); await connector.connect();
  const valid = { symbol: 'BTC/USDT', bid: 99, ask: 101, last: 100, timestamp: Date.now() };
  for (const body of [{}, { ...valid, symbol: 'ETH/USDT' }, { ...valid, timestamp: 1 }, { ...valid, bid: 102 }, { ...valid, last: NaN }]) {
    readTicker = async () => body; await assert.rejects(connector.getMarketSnapshot('BTC/USDT'));
  }
});
test('lectures concurrentes coalescées sans cache de résultat terminé', async () => {
  let calls = 0; readTicker = async symbol => { calls++; await new Promise(resolve => setImmediate(resolve)); return { symbol, bid: 99, ask: 101, last: 100, timestamp: Date.now() }; };
  const connector = build(); await connector.connect();
  await Promise.all(Array.from({ length: 30 }, () => connector.getMarketSnapshot('BTC/USDT')));
  assert.equal(calls, 1); await connector.getMarketSnapshot('BTC/USDT'); assert.equal(calls, 2);
});
test('401 et 5xx/timeout CCXT ne sont pas répétés et erreurs brutes supprimées', async () => {
  for (const E of [ccxt.AuthenticationError, ccxt.OnMaintenance, ccxt.RequestTimeout]) {
    let calls = 0; readBalance = async () => { calls++; throw new E('synthetic-sensitive-payload'); };
    await assert.rejects(build().connect(), error => {
      assert.ok(error instanceof Error); assert.doesNotMatch(error.message, /synthetic-sensitive/);
      assert.equal((error as Error & { retryable: boolean }).retryable, false); return true;
    }); assert.equal(calls, 1);
  }
  readBalance = async () => balance;
});
test('quota refusé: aucune répétition ni reconnexion contournant le refus', async () => {
  let calls = 0; readBalance = async () => { calls++; throw new ccxt.RateLimitExceeded('synthetic'); };
  const connector = build(); await assert.rejects(connector.connect());
  await assert.rejects(connector.connect(), error => {
    assert.ok(error instanceof Error);
    assert.deepEqual((error as Error & { phases: string[] }).phases, ['failed']);
    return true;
  });
  assert.equal(calls, 1); readBalance = async () => balance;
});
test('timeout non coopératif: rejet borné, réponse tardive sans reconnexion', async () => {
  let release!: (value: unknown) => void; readBalance = () => new Promise(resolve => { release = resolve; });
  const connector = build(5); await assert.rejects(connector.connect(), /unknown/);
  release(balance); await new Promise(resolve => setImmediate(resolve)); assert.equal(connector.isConnected(), false);
  readBalance = async () => balance;
});
test('disconnect puis nouvelle connexion: ancien client ne réactive rien', async () => {
  let release!: (value: unknown) => void; readBalance = () => new Promise(resolve => { release = resolve; });
  const connector = build(); const pending = assert.rejects(connector.connect());
  await new Promise(resolve => setImmediate(resolve)); const count = factories;
  await connector.disconnect(); readBalance = async () => balance; await connector.connect();
  release(balance); await pending; assert.equal(connector.isConnected(), true); assert.equal(factories, count + 1);
});
