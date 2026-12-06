// =============================================================================
// MIDAS — Broker connectors: shared contract test
// Same assertions run against every broker's mock — proves the normalized
// BrokerConnector interface behaves identically regardless of which broker
// is behind it.
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { BrokerConnector } from './types.ts';
import { generateClientOrderId } from './idempotency.ts';
import { MockBinanceConnector } from './binance/mock.ts';
import { MockMetaApiConnector } from './metaapi/mock.ts';
import { MockFundedNextConnector } from './fundednext/mock.ts';

interface ContractCase {
  name: string;
  symbol: string;
  quantity: number;
  build: () => BrokerConnector;
}

const CASES: ContractCase[] = [
  {
    name: 'binance',
    symbol: 'BTC/USDT',
    quantity: 0.01,
    build: () => new MockBinanceConnector({ apiKey: 'a'.repeat(20), secret: 'b'.repeat(20), testnet: true }, { userId: 'user-1' }),
  },
  {
    name: 'metaapi',
    symbol: 'EUR/USD',
    quantity: 0.1,
    build: () => new MockMetaApiConnector({ token: 'x'.repeat(20), accountId: 'acc-1' }, { userId: 'user-1' }),
  },
  {
    name: 'fundednext',
    symbol: 'EUR/USD',
    quantity: 0.1,
    build: () =>
      new MockFundedNextConnector(
        { login: '1', password: 'p', server: 's', programPhase: 'evaluation' },
        { userId: 'user-1' },
      ),
  },
];

for (const { name, symbol, quantity, build } of CASES) {
  test(`${name}: starts disconnected and connect() flips isConnected`, async () => {
    const connector = build();
    assert.equal(connector.isConnected(), false);
    await connector.connect();
    assert.equal(connector.isConnected(), true);
  });

  test(`${name}: full order lifecycle reaches a terminal status`, async () => {
    const connector = build();
    await connector.connect();
    const clientOrderId = generateClientOrderId('user-1', `contract-${name}`);
    const result = await connector.placeOrder({ clientOrderId, symbol, side: 'buy', type: 'market', quantity });
    assert.ok(['filled', 'partially_filled'].includes(result.status));
    const tracked = await connector.getOrder(clientOrderId);
    assert.equal(tracked.clientOrderId, clientOrderId);
  });

  test(`${name}: getPositions returns an array (even if empty) — never throws by default`, async () => {
    const connector = build();
    await connector.connect();
    const positions = await connector.getPositions();
    assert.ok(Array.isArray(positions));
  });

  test(`${name}: disconnect() is observable through isConnected and onDisconnect`, async () => {
    const connector = build();
    await connector.connect();
    let fired = false;
    connector.onDisconnect(() => { fired = true; });
    await connector.disconnect();
    assert.equal(connector.isConnected(), false);
    assert.equal(fired, true);
  });
}
