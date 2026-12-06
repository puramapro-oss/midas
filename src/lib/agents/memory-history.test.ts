import test from 'node:test';
import assert from 'node:assert/strict';
import { readMemoryHistory } from './memory-history.ts';
const row = (id: string, user = 'a', paper = true) => ({ id, user_id: user, is_paper_trade: paper, pair: 'BTC/USDT', status: 'closed', strategy: 'trend', pnl_basis: 'net', closed_at: new Date().toISOString(), pnl: 2, fees: 1 });
function db(rows: unknown[], filter = true, error: unknown = null, count?: number | null) {
  const predicates: ((r: Record<string, unknown>) => boolean)[] = [];
  const q = { select: () => q, eq: (key: string, value: unknown) => { predicates.push(r => r[key] === value); return q; }, gte: () => q, lte: () => q, order: () => q,
    limit: async () => { const data = filter ? rows.filter(r => predicates.every(p => p(r as Record<string, unknown>))) : rows; return { data, error, count: count === undefined ? data.length : count }; } };
  return { from: () => q } as never;
}
test('two accounts and modes return only their own rows, including resumed lookup', async () => {
  const rows = [row('a-paper'), row('a-live', 'a', false), row('b-paper', 'b')];
  for (const [userId, isPaper, expected] of [['a', true, 'a-paper'], ['b', true, 'b-paper'], ['a', false, 'a-live'], ['a', true, 'a-paper']] as const) {
    const result = await readMemoryHistory(db(rows), 'BTC/USDT', { userId, isPaper });
    assert.deepEqual(result.trades.map(r => r.id), [expected]); assert.equal(result.atomicSnapshot, false);
  }
});
test('missing identity/mode, foreign row, unknown provenance, truncation and DB failure are explicit', async () => {
  await assert.rejects(readMemoryHistory(db([]), 'BTC/USDT', undefined as never), /SCOPE_REQUIRED/);
  const scope = { userId: 'a', isPaper: true };
  for (const rows of [[row('b', 'b')], [{ ...row('a'), closed_at: 'bad' }], [row('a'), row('a')]]) await assert.rejects(readMemoryHistory(db(rows, false), 'BTC/USDT', scope), /INVALID/);
  await assert.rejects(readMemoryHistory(db([{ ...row('a'), pnl_basis: null }]), 'BTC/USDT', scope), /BASIS_UNKNOWN/);
  await assert.rejects(readMemoryHistory(db(Array.from({ length: 501 }, (_, i) => row(String(i)))), 'BTC/USDT', scope), /INCOMPLETE/);
  await assert.rejects(readMemoryHistory(db([], true, { message: 'private' }), 'BTC/USDT', scope), /UNAVAILABLE/);
  await assert.rejects(readMemoryHistory(db([row('a')], true, null, 2), 'BTC/USDT', scope), /INCOMPLETE/);
  await assert.rejects(readMemoryHistory(db([], true, null, null), 'BTC/USDT', scope), /INCOMPLETE/);
});
