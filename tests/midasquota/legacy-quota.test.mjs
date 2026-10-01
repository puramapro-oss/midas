// Legacy helper regressions: formerly RED on base 52140ba.
// No provider, credentials, database, or network is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { claimDailyTradeUse, enforceMaxPositions } from '../../src/lib/trading/trade-quota.ts';

function client({ used = 0, count = 1, countError = null, writeError = null,
  status = 'open', missingTrade = false } = {}) {
  const state = { used, status, writes: 0, filters: [] };
  return {
    state,
    from(table) {
      let patch;
      const filters = [];
      const query = {
        select() { return query; },
        eq(key, value) { filters.push([key, value]); return query; },
        is(key, value) { filters.push([key, value]); return query; },
        update(value) { patch = value; return query; },
        async single() { return { data: { daily_trades_used: state.used }, error: null }; },
        async maybeSingle() {
          state.writes++;
          if (writeError) return { data: null, error: writeError };
          const matches = filters.every(([key, value]) => key !== 'daily_trades_used' || value === state.used);
          if (!matches) return { data: null, error: null };
          state.used = patch.daily_trades_used;
          return { data: { id: 'user-a' }, error: null };
        },
        then(resolve, reject) {
          if (table !== 'trades') return Promise.reject(new Error('unexpected query')).then(resolve, reject);
          if (!patch) return Promise.resolve({ count, error: countError }).then(resolve, reject);
          state.writes++;
          state.filters = filters;
          const matches = filters.every(([key, value]) => key !== 'status' || value === state.status);
          if (!writeError && !missingTrade && matches) state.status = patch.status;
          return Promise.resolve({ data: null, error: writeError }).then(resolve, reject);
        },
      };
      return query;
    },
  };
}

const position = { userId: 'user-a', tradeId: 'trade-a', maxPositions: 3 };

test('control: known count below limit keeps the position', async () => {
  assert.deepEqual(await enforceMaxPositions(client(), position), { kept: true, openCount: 1 });
});

test('control: exhausted daily quota makes no write', async () => {
  const db = client({ used: 5 });
  assert.equal((await claimDailyTradeUse(db, { userId: 'user-a', limit: 5 })).statut, 'limite_atteinte');
  assert.equal(db.state.writes, 0);
});

test('count error must never authorize a position', async () => {
  const db = client({ count: null, countError: { message: 'synthetic count failure' } });
  assert.notEqual((await enforceMaxPositions(db, position)).kept, true);
});

test('unknown count must never be interpreted as zero positions', async () => {
  assert.notEqual((await enforceMaxPositions(client({ count: null }), position)).kept, true);
});

test('failed cancellation must be reported as an error, not a completed cancellation', async () => {
  const db = client({ count: 4, writeError: { message: 'synthetic write failure' } });
  await assert.rejects(() => enforceMaxPositions(db, position));
});

test('concurrent close must not be overwritten by cancellation', async () => {
  const db = client({ count: 4, status: 'closed' });
  await enforceMaxPositions(db, position);
  assert.equal(db.state.status, 'closed');
});

test('cancellation must explicitly constrain the owning user', async () => {
  const db = client({ count: 4 });
  await enforceMaxPositions(db, position);
  assert.ok(db.state.filters.some(([key, value]) => key === 'user_id' && value === 'user-a'));
});

test('negative persisted daily counter must fail closed without mutation', async () => {
  const db = client({ used: -10 });
  assert.equal((await claimDailyTradeUse(db, { userId: 'user-a', limit: 5 })).statut, 'erreur');
  assert.equal(db.state.writes, 0);
});

test('invalid daily limit must fail closed without mutation', async () => {
  const db = client();
  assert.equal((await claimDailyTradeUse(db, { userId: 'user-a', limit: NaN })).statut, 'erreur');
  assert.equal(db.state.writes, 0);
});

test('a definitive SQL write error must not be retried as CAS contention', async () => {
  const db = client({ writeError: { message: 'synthetic permission error' } });
  assert.equal((await claimDailyTradeUse(db, { userId: 'user-a', limit: 5 })).statut, 'erreur');
  assert.equal(db.state.writes, 1);
});

test('nullable schema counter must support its documented zero default', async () => {
  const db = client({ used: null });
  assert.equal((await claimDailyTradeUse(db, { userId: 'user-a', limit: 5 })).statut, 'autorise');
  assert.equal(db.state.used, 1);
});
