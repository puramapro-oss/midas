import test from 'node:test';
import assert from 'node:assert/strict';
import { MetaApiConnector } from './connector.ts';
import { FundedNextConnector } from '../fundednext/connector.ts';

const account = { balance: 1000, equity: 1100, margin: 200, freeMargin: 900, currency: 'EUR' };
const credentials = { token: 'synthetic-token-00000000', accountId: 'synthetic-account' };
const funded = { login: '10001', password: 'synthetic-password', server: 'Synthetic-Demo', programPhase: 'evaluation' };

for (const kind of ['metaapi', 'fundednext'] as const) {
  const build = (fetchImpl: typeof fetch, timeoutMs = 50) => kind === 'metaapi'
    ? new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl, timeoutMs })
    : new FundedNextConnector(funded, { userId: 'synthetic-user', fetchImpl, timeoutMs });

  test(`${kind}: compte valide préserve devise, marge et fonds disponibles`, async () => {
    const connector = build(async () => Response.json(account));
    await connector.connect();
    const result = await connector.getAccountSnapshot();
    assert.deepEqual(result.balances, [{ currency: 'EUR', free: 900, used: 200, total: 1100 }]);
  });
  test(`${kind}: 200 malformé ne valide pas des identifiants`, async () => {
    for (const body of [{}, { ...account, equity: '1100' }, { ...account, currency: '' }, { ...account, margin: -1 }]) {
      const connector = build(async () => Response.json(body));
      await assert.rejects(connector.connect()); assert.equal(connector.isConnected(), false);
    }
  });
  test(`${kind}: prix exact, fraîcheur, horodatage fournisseur, OHLC non inventé`, async () => {
    let price: unknown = { symbol: 'EURUSD', bid: 1.1, ask: 1.2, time: new Date().toISOString() };
    const connector = build(async url => Response.json(String(url).endsWith('account-information') ? account : price));
    await connector.connect();
    const result = await connector.getMarketSnapshot('EUR/USD');
    assert.equal(result.timestamp, Date.parse((price as { time: string }).time));
    for (const invalid of [{ bid: 1.1, ask: 1.2 }, { symbol: 'GBPUSD', bid: 1.1, ask: 1.2, time: new Date().toISOString() },
      { symbol: 'EURUSD', bid: 1.2, ask: 1.1, time: new Date().toISOString() },
      { symbol: 'EURUSD', bid: 1.1, ask: 1.2, time: new Date(Date.now() - 180_000).toISOString() }]) {
      price = invalid; await assert.rejects(connector.getMarketSnapshot('EUR/USD'));
    }
  });
  for (const status of [401, 403, 429, 451]) {
    test(`${kind}: refus ${status} une seule demande`, async () => {
      let calls = 0;
      const connector = build(async () => { calls++; return Response.json({}, { status, headers: { 'Retry-After': '10' } }); });
      await assert.rejects(connector.connect()); assert.equal(calls, 1); assert.equal(connector.isConnected(), false);
    });
  }
  test(`${kind}: déconnexion invalide une connexion tardive`, async () => {
    let release!: (value: Response) => void;
    const connector = build(async () => new Promise(resolve => { release = resolve; }));
    const connecting = connector.connect();
    const rejected = assert.rejects(connecting);
    await new Promise(resolve => setImmediate(resolve)); await connector.disconnect();
    release(Response.json(account));
    await rejected; assert.equal(connector.isConnected(), false);
  });
  test(`${kind}: timeout JSON, résultat inconnu sans fuite d’erreur brute`, async () => {
    const connector = build(async () => ({ status: 200, ok: true, json: () => new Promise(() => {}) } as Response), 5);
    await assert.rejects(connector.connect(), /timeout|timed out|unknown/i);
    assert.equal(connector.isConnected(), false);
  });
  test(`${kind}: 202 accepté ne confirme ni résultat ni authentification`, async () => {
    const connector = build(async () => Response.json(account, { status: 202 }));
    await assert.rejects(connector.connect(), error => {
      assert.ok(error instanceof Error);
      assert.equal((error as Error & { state: string }).state, 'unknown');
      assert.deepEqual((error as Error & { phases: string[] }).phases, ['sent', 'accepted', 'unknown']);
      return true;
    });
    assert.equal(connector.isConnected(), false);
  });
  test(`${kind}: compte coalescé, ancienne lecture rejetée après une demande plus récente`, async () => {
    let release!: (value: Response) => void;
    let calls = 0;
    const connector = build(async () => {
      calls++;
      return calls === 1 ? Response.json(account) : new Promise(resolve => { release = resolve; });
    });
    await connector.connect();
    const older = assert.rejects(connector.getAccountSnapshot(), /superseded/);
    const newer = connector.getAccountSnapshot();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 2);
    release(Response.json({ ...account, equity: 1200 }));
    await older;
    assert.equal((await newer).equity, 1200);
  });
  test(`${kind}: prix tardif après déconnexion ne devient pas un snapshot`, async () => {
    let release!: (value: Response) => void;
    const connector = build(async url => String(url).endsWith('account-information')
      ? Response.json(account) : new Promise(resolve => { release = resolve; }));
    await connector.connect();
    const rejected = assert.rejects(connector.getMarketSnapshot('EUR/USD'));
    await new Promise(resolve => setImmediate(resolve)); await connector.disconnect();
    release(Response.json({ symbol: 'EURUSD', bid: 1.1, ask: 1.2, time: new Date().toISOString() }));
    await rejected;
  });
}

test('FundedNext sans bridge authentifié ne tente aucun réseau réel', async t => {
  let calls = 0; t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json(account); });
  const connector = new FundedNextConnector(funded, { userId: 'synthetic-user' });
  await assert.rejects(connector.connect(), /bridge|provision/i); assert.equal(calls, 0);
});
