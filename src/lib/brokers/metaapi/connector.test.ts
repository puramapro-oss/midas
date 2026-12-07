import test from 'node:test';
import assert from 'node:assert/strict';
import { MetaApiConnector } from './connector.ts';
import { FundedNextConnector } from '../fundednext/connector.ts';

const account = { balance: 1000, equity: 1100, credit: 0, margin: 200, freeMargin: 900, currency: 'EUR' };
const credentials = { token: 'synthetic-token-00000000', accountId: 'synthetic-account' };
const funded = { login: '10001', password: 'synthetic-password', server: 'Synthetic-Demo', programPhase: 'evaluation' };

test('MetaApi retains broker stop, tick, trading and valuation constraints without inventing missing ones', async () => {
  let specification = { symbol: 'EURUSD', minVolume: .01, maxVolume: 100, volumeStep: .01,
    contractSize: 100_000, profitCurrency: 'USD', allowedOrderTypes: ['SYMBOL_ORDER_MARKET', 'SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'],
    tradeMode: 'SYMBOL_TRADE_MODE_FULL', priceCalculationMode: 'SYMBOL_CALC_MODE_FOREX',
    tickSize: .00001, point: .00001, stopsLevel: 20, freezeLevel: 10 };
  const connector = new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl: async url =>
    Response.json(String(url).endsWith('account-information') ? account : specification) });
  await connector.connect();
  assert.deepEqual(await connector.getLiveSymbolSpecification('EUR/USD'), specification);
  specification = { ...specification, stopsLevel: undefined as unknown as number };
  assert.equal((await connector.getLiveSymbolSpecification('EUR/USD')).stopsLevel, undefined);
  await connector.disconnect();
});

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

test('MetaApi lit les positions fournisseur sans les confondre avec le moteur paper', async () => {
  const seen: string[] = [];
  const connector = new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl: async url => {
    seen.push(String(url));
    if (String(url).endsWith('account-information')) return Response.json(account);
    if (String(url).endsWith('/positions')) return Response.json([{ id: 'p-1', type: 'POSITION_TYPE_BUY',
      symbol: 'EURUSD', volume: 0.1, openPrice: 1.08, unrealizedProfit: 12.5 }]);
    return Response.json({}, { status: 404 });
  } });
  await connector.connect();
  assert.deepEqual(await connector.getPositions(), [{ symbol: 'EURUSD', side: 'buy', quantity: 0.1,
    entryPrice: 1.08, unrealizedPnl: 12.5 }]);
  assert.equal(seen.some(url => url.endsWith('/positions')), true);
  assert.equal(seen.some(url => /order|trade/i.test(new URL(url).pathname)), false);
});

test('MetaApi préserve séparément solde, équité et marge du compte fournisseur', async () => {
  const connector = new MetaApiConnector(credentials, {
    userId: 'synthetic-user',
    fetchImpl: async () => Response.json(account),
  });
  await connector.connect();
  assert.deepEqual(await connector.getAccountDetails(), account);
});

test('MetaApi lit et valide la taille de contrat réelle utilisée par le risque live', async () => {
  let specification: unknown = { symbol: 'EURUSD', minVolume: 0.01, maxVolume: 100, volumeStep: 0.01,
    contractSize: 100_000, profitCurrency: 'USD', allowedOrderTypes: ['SYMBOL_ORDER_MARKET', 'SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'] };
  const connector = new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl: async url =>
    Response.json(String(url).endsWith('account-information') ? account : specification) });
  await connector.connect();
  assert.deepEqual(await connector.getLiveSymbolSpecification('EUR/USD'), specification);
  for (const invalid of [{ ...specification as object, contractSize: 0 }, { ...specification as object, symbol: 'GBPUSD' },
    { ...specification as object, allowedOrderTypes: ['SYMBOL_ORDER_MARKET', 3] }]) {
    specification = invalid;
    await assert.rejects(connector.getLiveSymbolSpecification('EUR/USD'), /specification/);
  }
});

test('MetaApi valide identité, serveur, état de connexion et historique borné', async () => {
  const start = new Date('2026-10-01T00:00:00.000Z');
  const end = new Date('2026-10-02T00:00:00.000Z');
  const historyUrls: string[] = [];
  const connector = new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl: async url => {
    const path = String(url);
    if (path.endsWith('account-information')) return Response.json(account);
    if (path.includes('mt-provisioning-api')) return Response.json({ _id: credentials.accountId,
      name: 'MIDAS-Vantage-MT4-RO', server: 'VantageMarkets-Live 6', version: 4,
      state: 'DEPLOYED', connectionStatus: 'CONNECTED' });
    if (path.includes('/history-deals/time/')) {
      historyUrls.push(path);
      return Response.json({ deals: [{ id: 'd-1', positionId: 'p-1', orderId: 'o-1', type: 'DEAL_TYPE_BUY',
        symbol: 'EURUSD', volume: 0.1, price: 1.08, profit: 4, commission: -0.2, swap: 0,
        time: '2026-10-01T10:00:00.000Z' }] });
    }
    return Response.json({}, { status: 404 });
  } });
  await connector.connect();
  assert.equal((await connector.getProvisioningStatus()).connectionStatus, 'CONNECTED');
  assert.deepEqual(await connector.getHistory(start, end, 25, 50), [{ id: 'd-1', positionId: 'p-1',
    orderId: 'o-1', type: 'DEAL_TYPE_BUY', symbol: 'EURUSD', volume: 0.1, price: 1.08,
    profit: 4, commission: -0.2, swap: 0, timestamp: Date.parse('2026-10-01T10:00:00.000Z') }]);
  assert.match(historyUrls[0] ?? '', /\?offset=50&limit=25$/);
  await assert.rejects(connector.getHistory(end, start), /range/);
  await assert.rejects(connector.getHistory(start, end, 1001), /limit/);
  await assert.rejects(connector.getHistory(start, end, 25, -1), /range|limit/);
});

test('MetaApi refuse une page historique hors fenêtre demandée', async () => {
  const start = new Date('2026-10-01T00:00:00.000Z');
  const end = new Date('2026-10-02T00:00:00.000Z');
  const connector = new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl: async url =>
    Response.json(String(url).endsWith('account-information') ? account : { deals: [{ id: 'future-deal',
      type: 'DEAL_TYPE_BUY', symbol: 'EURUSD', volume: 0.1, price: 1.08, profit: 4,
      commission: -0.2, swap: 0, time: '2026-10-02T00:00:00.001Z' }] }) });
  await connector.connect();
  await assert.rejects(connector.getHistory(start, end), /outside requested/);
});

test('MetaApi se reconnecte avec une nouvelle génération après coupure', async () => {
  let calls = 0;
  const connector = new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl: async () => {
    calls++;
    return Response.json(account);
  } });
  await connector.connect();
  await connector.disconnect();
  await connector.connect();
  assert.equal(connector.isConnected(), true);
  assert.equal(calls, 2);
});

test('MetaApi rejects contradictory contract volume bounds before risk sizing', async () => {
  let limits = { minVolume: 1, maxVolume: 0.1, volumeStep: 0.01 };
  const connector = new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl: async url =>
    Response.json(String(url).endsWith('account-information') ? account : { symbol: 'EURUSD', ...limits,
      contractSize: 100_000, profitCurrency: 'USD', allowedOrderTypes: ['SYMBOL_ORDER_MARKET'] }) });
  await connector.connect();
  await assert.rejects(connector.getLiveSymbolSpecification('EUR/USD'), /specification invalid/);
  limits = { minVolume: 0.01, maxVolume: 0.1, volumeStep: 1 };
  await assert.rejects(connector.getLiveSymbolSpecification('EUR/USD'), /specification invalid/);
});

test('MetaApi cannot reuse a specification returned after disconnect', async () => {
  let release!: (response: Response) => void;
  const connector = new MetaApiConnector(credentials, { userId: 'synthetic-user', fetchImpl: async url =>
    String(url).endsWith('account-information') ? Response.json(account) : new Promise(resolve => { release = resolve; }) });
  await connector.connect();
  const rejected = assert.rejects(connector.getLiveSymbolSpecification('EUR/USD'));
  await new Promise(resolve => setImmediate(resolve)); await connector.disconnect();
  release(Response.json({ symbol: 'EURUSD', minVolume: 0.01, maxVolume: 100, volumeStep: 0.01,
    contractSize: 100_000, profitCurrency: 'USD', allowedOrderTypes: ['SYMBOL_ORDER_MARKET'] }));
  await rejected; assert.equal(connector.isConnected(), false);
});
