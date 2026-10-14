import test from 'node:test';
import assert from 'node:assert/strict';
import { readPendingPaper, rememberPaperOpen, rememberPaperClose, forgetPaperClose } from './paper-pending';
const intent = { operation_id: '11111111-1111-4111-8111-111111111111', pair: 'BTC/USDT', side: 'buy' as const, quoteAmount: 100.05, stopLossPct: 2, takeProfitPct: 4 };
function store() { const data = new Map<string, string>(); return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } }; }
test('pending openings remain owner-bound, stable and explicit, without tokens', () => {
  const storage = store(); rememberPaperOpen('A', intent, storage);
  assert.deepEqual(readPendingPaper('A', storage).open, intent);
  assert.equal(readPendingPaper('B', storage).open, null);
  assert.throws(() => rememberPaperOpen('A', { ...intent, quoteAmount: 200 }, storage));
  rememberPaperOpen('A', { ...intent }, storage);
  rememberPaperOpen('A', null, storage); assert.equal(readPendingPaper('A', storage).open, null);
});
test('corruption, forged owner, forbidden fields and failed storage never replace pending intents', () => {
  const storage = store(); storage.setItem('midas-paper-pending-v1:A', '{');
  assert.throws(() => readPendingPaper('A', storage));
  storage.setItem('midas-paper-pending-v1:A', JSON.stringify({ version: 1, ownerId: 'B', open: intent, closes: [] }));
  assert.throws(() => readPendingPaper('A', storage));
  assert.throws(() => rememberPaperOpen('C', { ...intent, token: 'forbidden' } as typeof intent, storage));
  assert.throws(() => rememberPaperOpen('C', intent, { getItem: () => null, setItem: () => { throw Error('storage unavailable'); } }));
});
test('pending close keeps the original observed amounts, deduplicates and clears only its ID', () => {
  const storage = store(); const trade = { id: 'one', pair: 'BTC/USDT', side: 'buy' as const, quantity: 1, quote_amount: 100,
    entry_price: 100, exit_price: null, fees: .1, netPnl: null, pnlBasis: null, status: 'open' as const, strategy: null, created_at: '2026-10-12T00:00:00Z', closed_at: null };
  rememberPaperClose('A', trade, storage); rememberPaperClose('A', { ...trade }, storage);
  assert.equal(readPendingPaper('A', storage).closes.length, 1);
  assert.equal(readPendingPaper('B', storage).closes.length, 0);
  assert.throws(() => rememberPaperClose('A', { ...trade, fees: 0 }, storage));
  forgetPaperClose('B', 'one', storage); assert.equal(readPendingPaper('A', storage).closes.length, 1);
  forgetPaperClose('A', 'one', storage); assert.equal(readPendingPaper('A', storage).closes.length, 0);
});
