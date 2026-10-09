// =============================================================================
// MIDAS — M1 Binance connector: M3 risk-engine shape-compatibility documentation
// Self-contained: never imports M3 code (different branch/worktree, would
// couple this test's result to whichever M3 commit happens to be checked out
// elsewhere). Instead it mirrors the exact M3 shapes as plain interfaces,
// each annotated with its real source file/line at audit time
// (see CONTRACT-COMPAT-M1-M3.md), and proves at runtime that this module's
// own mock output does not already satisfy them.
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { MockBinanceConnector } from './mock.ts';
import { generateClientOrderId } from '../idempotency.ts';

const CREDS = { apiKey: 'a'.repeat(20), secret: 'b'.repeat(20), testnet: true };

/** Mirrors src/lib/trading/risk-manager.ts:32-43 (M3, snake_case, as of bb62200). */
interface M3OpenPositionShape {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  entry_price: number;
  current_price: number;
  quantity: number;
  unrealized_pnl: number;
  leverage: number;
  allocation_pct: number;
  opened_at: number;
}

/** Mirrors src/types/exchange.ts:24-31 (M3 OrderStatus, as of bb62200). */
const M3_ORDER_STATUS_VALUES = ['pending', 'open', 'partially_filled', 'filled', 'cancelled', 'expired', 'rejected'];

test('M1 Position output uses camelCase and is missing fields M3 OpenPosition requires', async () => {
  const connector = new MockBinanceConnector(CREDS, { userId: 'user-1' });
  await connector.connect();
  await connector.placeOrder({
    clientOrderId: generateClientOrderId('user-1', 'shape-check'),
    symbol: 'BTC/USDT',
    side: 'buy',
    type: 'market',
    quantity: 0.01,
  });

  const [position] = await connector.getPositions();
  assert.ok(position, 'expected one open position after a filled buy');

  // M1 shape present (camelCase).
  assert.equal(typeof position.entryPrice, 'number');
  assert.equal(typeof position.unrealizedPnl, 'number');

  // M3's snake_case equivalents are simply absent on the M1 object — direct
  // assignment to M3OpenPositionShape would fail at compile time, and at
  // runtime every one of these fields is undefined, not just renamed.
  const asM3Shape = position as unknown as Partial<M3OpenPositionShape>;
  const m3OnlyFields: (keyof M3OpenPositionShape)[] = ['id', 'entry_price', 'current_price', 'unrealized_pnl', 'leverage', 'allocation_pct', 'opened_at'];
  for (const m3Field of m3OnlyFields) {
    assert.equal(asM3Shape[m3Field], undefined, `M1 Position unexpectedly has M3 field "${m3Field}" — compat doc is stale`);
  }
});

test('M1 OrderResult.status can take the value "canceled" (one L) — absent from M3\'s "cancelled" (two Ls) vocabulary', async () => {
  // A fill planner that only fills half the order keeps it 'partially_filled'
  // (not 'filled') so cancelOrder() below actually transitions its status,
  // instead of short-circuiting on an already-terminal order.
  const connector = new MockBinanceConnector(CREDS, {
    userId: 'user-1',
    fillPlanner: (request, price) => [{ quantity: request.quantity / 2, price }],
  });
  await connector.connect();

  const clientOrderId = generateClientOrderId('user-1', 'shape-check-status');
  const placed = await connector.placeOrder({ clientOrderId, symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: 0.01 });
  assert.equal(placed.status, 'partially_filled'); // shared string — both vocabularies have this one.

  const canceled = await connector.cancelOrder(clientOrderId);
  assert.equal(canceled.status, 'canceled');
  assert.ok(
    !M3_ORDER_STATUS_VALUES.includes(canceled.status),
    'M1\'s "canceled" must not collide with M3\'s "cancelled" — any code comparing the two literally would miss this state',
  );
  assert.ok(!M3_ORDER_STATUS_VALUES.includes('submitted'), 'M3 has no "submitted" status — "open" is its closest equivalent, not a shared string');
});
