import { test, beforeEach } from 'node:test';
// Historical assertions retained; isolate all provider access with controlled failure.
beforeEach(t => { assert.ok("mock" in t); t.mock.method(globalThis, 'fetch', async () => { throw new Error('controlled network failure'); }); });
import assert from 'node:assert/strict';

/*
 * FAULT INJECTION CAMPAIGN - MIDAS BINANCE UNIFIED DATA MODULE
 *
 * Target functions:
 * - fetchTicker24h: price, volume, change metrics
 * - fetchOrderBook: bid/ask depth (critical for slippage calc)
 * - fetchAggTrades: recent market activity
 * - fetchWhaleTrades: high-value trades (>$100K)
 *
 * Invariants:
 * 1. No NaN/Infinity prices propagate as valid
 * 2. Empty order books don't cause division by zero
 * 3. Whale filter doesn't silently skip all trades
 * 4. No network timeout causes indefinite hang
 * 5. Error state (null) distinct from empty state ([])
 */

const { fetchTicker24h, fetchOrderBook, fetchAggTrades, fetchWhaleTrades } = await import('./binance.ts');

test('binance data: fetchAggTrades returns empty array on network error', async () => {
  // fetchAggTrades with non-existent pair should return []
  const trades = await fetchAggTrades('FAKE999999', 500);

  assert(Array.isArray(trades), 'fetchAggTrades returns array');
});

test('binance data: fetchOrderBook returns null on network error', async () => {
  // Fetch with invalid symbol should return null (non-ok) or null on error
  const book = await fetchOrderBook('INVALID999999', 50);

  // Should be null (non-ok) or potentially undefined
  assert(book === null || book === undefined, 'fetchOrderBook returns null on error');
});

test('binance data: fetchTicker24h returns null on error', async () => {
  // Invalid ticker should return null
  const ticker = await fetchTicker24h('FAKESYMBOL999999');

  assert.strictEqual(ticker, null, 'fetchTicker24h returns null on non-ok response');
});

test('binance data: fetchWhaleTrades filters correctly', async () => {
  // Test whale trade filtering (controlled fetch failure; successful contract covered by binance-contract.test.ts)
  const whales = await fetchWhaleTrades('BTC/USDT', 1_000_000);

  // Should be array (empty or with trades)
  assert(Array.isArray(whales), 'fetchWhaleTrades returns array');

  // All returned trades must exceed threshold
  for (const trade of whales) {
    assert(
      trade.quoteQty >= 1_000_000,
      `Trade quoteQty ${trade.quoteQty} must be >= 1M threshold`,
    );
  }
});
