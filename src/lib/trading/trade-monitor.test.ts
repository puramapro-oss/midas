import { test } from 'node:test';
import assert from 'node:assert/strict';

/*
 * TRADE MONITOR — SL/TP/trailing lifecycle, closing, concurrency
 *
 * Target: monitorPositions (src/lib/trading/trade-monitor.ts)
 *
 * Invariants:
 * 1. A buy position whose price falls to/through stop_loss closes at the
 *    stop price; a sell position mirrors this on the way up.
 * 2. A buy position whose price rises to/through take_profit closes at the
 *    TP price; a sell position mirrors this on the way down.
 * 3. Stop loss is checked before take profit: if a single price somehow
 *    satisfies both, capital preservation (SL) wins.
 * 4. A live (non-paper) position is never mutated — monitoring-only, logged
 *    as an error instead of silently skipped.
 * 5. Two overlapping monitor runs racing to close the SAME position can
 *    never both "win": the close update is guarded by status='open' at the
 *    database level, so the loser's update affects zero rows and must not
 *    report a second close action for a position already closed by the
 *    other run (this is the exact TOCTOU this test suite exists to pin).
 * 6. One position throwing (bad data, DB failure) does not stop the batch.
 *
 * Fake Supabase: a minimal thenable query-builder stub that supports every
 * chain shape trade-monitor.ts actually uses (select().eq().eq(),
 * update().eq(), update().eq().eq().select()) against an in-memory row Map,
 * including the status-guard semantics the fix depends on.
 */

function createFakeSupabase(initialRows: Record<string, unknown>[]) {
  const rows = new Map(initialRows.map((r) => [r.id as string, { ...r }]));
  const updateLog: Array<{ id: unknown; filters: Record<string, unknown>; patch: Record<string, unknown> }> = [];

  function makeQuery() {
    const state: {
      mode: 'select' | 'update' | null;
      patch: Record<string, unknown> | null;
      filters: Record<string, unknown>;
      wantSelect: boolean;
    } = { mode: null, patch: null, filters: {}, wantSelect: false };

    function execute() {
      if (state.mode === 'update') {
        const id = state.filters.id as string;
        const row = rows.get(id);
        const statusGuarded = 'status' in state.filters;
        const matches = Boolean(row) && (!statusGuarded || row?.status === state.filters.status);
        updateLog.push({ id, filters: { ...state.filters }, patch: { ...(state.patch ?? {}) } });
        if (matches && row && state.patch) {
          Object.assign(row, state.patch);
        }
        const affected = matches ? [{ id }] : [];
        return { data: affected, error: null };
      }

      let result = Array.from(rows.values());
      for (const [field, value] of Object.entries(state.filters)) {
        result = result.filter((r) => r[field] === value);
      }
      return { data: result.map((r) => ({ ...r })), error: null };
    }

    const api = {
      select(_cols?: string) {
        state.mode = state.mode ?? 'select';
        state.wantSelect = true;
        return api;
      },
      update(patch: Record<string, unknown>) {
        state.mode = 'update';
        state.patch = patch;
        return api;
      },
      eq(field: string, value: unknown) {
        state.filters[field] = value;
        return api;
      },
      then(resolve: (v: unknown) => void, reject: (e: unknown) => void) {
        try {
          resolve(execute());
        } catch (err) {
          reject(err);
        }
      },
    };

    return api;
  }

  return {
    rows,
    updateLog,
    from(table: string) {
      if (table !== 'trades') throw new Error(`unexpected table ${table}`);
      return makeQuery();
    },
  };
}

function basePosition(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pos-1',
    user_id: 'user-1',
    pair: 'BTC/USDT',
    side: 'buy',
    entry_price: 100,
    current_price: 100,
    quantity: 1,
    stop_loss: 90,
    take_profit: 120,
    trailing_stop_pct: null,
    trailing_stop_highest: null,
    trailing_stop_lowest: null,
    breakeven_activated: true, // avoid breakeven noise in unrelated tests
    leverage: 1,
    is_paper_trade: true,
    status: 'open',
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

test('a buy position hitting stop loss closes at the stop price', async (t) => {
  const supabase = createFakeSupabase([basePosition({ current_price: 89 })]);
  t.mock.module('@/lib/supabase/server', { exports: { createServiceClient: () => supabase } });
  const { monitorPositions } = await import(`./trade-monitor.ts?case=${1}`);

  const result = await monitorPositions('user-1');

  assert.equal(result.actions_taken.length, 1);
  assert.equal(result.actions_taken[0].action, 'close_sl');
  assert.equal(result.actions_taken[0].close_price, 90);
  const row = supabase.rows.get('pos-1');
  assert.equal(row?.status, 'closed');
  assert.equal(row?.close_reason, 'stop_loss');
  assert.equal(row?.pnl, (90 - 100) * 1); // buy, loss of 10
});

test('a sell position hitting stop loss on the way up closes at the stop price', async (t) => {
  const supabase = createFakeSupabase([
    basePosition({ side: 'sell', entry_price: 100, stop_loss: 110, take_profit: 80, current_price: 111 }),
  ]);
  t.mock.module('@/lib/supabase/server', { exports: { createServiceClient: () => supabase } });
  const { monitorPositions } = await import(`./trade-monitor.ts?case=${2}`);

  const result = await monitorPositions('user-1');

  assert.equal(result.actions_taken[0].action, 'close_sl');
  assert.equal(result.actions_taken[0].close_price, 110);
  assert.equal(supabase.rows.get('pos-1')?.pnl, (100 - 110) * 1); // sell, loss of 10
});

test('a buy position hitting take profit closes at the TP price', async (t) => {
  const supabase = createFakeSupabase([basePosition({ current_price: 121 })]);
  t.mock.module('@/lib/supabase/server', { exports: { createServiceClient: () => supabase } });
  const { monitorPositions } = await import(`./trade-monitor.ts?case=${3}`);

  const result = await monitorPositions('user-1');

  assert.equal(result.actions_taken[0].action, 'close_tp');
  assert.equal(result.actions_taken[0].close_price, 120);
  assert.equal(supabase.rows.get('pos-1')?.pnl, (120 - 100) * 1);
});

test('stop loss is checked before take profit when a single price satisfies both', async (t) => {
  // Contrived but deliberate: stop_loss (110) sits ABOVE take_profit (105) for
  // a buy position, so a price of 108 satisfies both slHit (<=110) and tpHit
  // (>=105). The function must still treat this as a stop-loss exit.
  const supabase = createFakeSupabase([
    basePosition({ stop_loss: 110, take_profit: 105, current_price: 108 }),
  ]);
  t.mock.module('@/lib/supabase/server', { exports: { createServiceClient: () => supabase } });
  const { monitorPositions } = await import(`./trade-monitor.ts?case=${4}`);

  const result = await monitorPositions('user-1');

  assert.equal(result.actions_taken.length, 1);
  assert.equal(result.actions_taken[0].action, 'close_sl');
});

test('a live (non-paper) position is never mutated and is reported as an error, not silently skipped', async (t) => {
  const supabase = createFakeSupabase([basePosition({ is_paper_trade: false, current_price: 50 })]);
  t.mock.module('@/lib/supabase/server', { exports: { createServiceClient: () => supabase } });
  const { monitorPositions } = await import(`./trade-monitor.ts?case=${5}`);

  const result = await monitorPositions('user-1');

  assert.equal(result.actions_taken.length, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /cannot mutate local state/);
  assert.equal(supabase.rows.get('pos-1')?.status, 'open', 'a live position must never be closed by this function');
});

test('two overlapping monitor runs racing on the same position close it exactly once', async (t) => {
  const supabase = createFakeSupabase([basePosition({ current_price: 89 })]);
  t.mock.module('@/lib/supabase/server', { exports: { createServiceClient: () => supabase } });
  const { monitorPositions } = await import(`./trade-monitor.ts?case=${6}`);

  // Two "cron invocations" racing on the identical open position.
  const [resultA, resultB] = await Promise.all([
    monitorPositions('user-1'),
    monitorPositions('user-1'),
  ]);

  const totalCloseActions =
    resultA.actions_taken.filter((a: { action: string }) => a.action === 'close_sl').length +
    resultB.actions_taken.filter((a: { action: string }) => a.action === 'close_sl').length;

  assert.equal(totalCloseActions, 1, 'exactly one of the two concurrent runs must report the close');
  assert.equal(supabase.rows.get('pos-1')?.status, 'closed');

  // The losing run's guarded UPDATE must have been attempted (and seen 0 rows
  // affected) rather than silently never trying.
  const closeAttempts = supabase.updateLog.filter(
    (entry) => entry.patch.status === 'closed' && entry.filters.status === 'open',
  );
  assert.equal(closeAttempts.length, 2, 'both runs must attempt the guarded close update');
});

test('one position throwing (e.g. a DB failure on its update) does not stop the batch', async (t) => {
  const goodPosition = basePosition({ id: 'pos-good', current_price: 89 });
  const badPosition = basePosition({ id: 'pos-bad', current_price: 89 });
  const supabase = createFakeSupabase([badPosition, goodPosition]);

  // Simulate a DB failure specifically on pos-bad's close update (e.g. a
  // dropped connection), independent of the row's data shape.
  const realFrom = supabase.from.bind(supabase);
  supabase.from = (table: string) => {
    const query = realFrom(table);
    const originalEq = query.eq;
    query.eq = (field: string, value: unknown) => {
      if (field === 'id' && value === 'pos-bad') {
        throw new Error('simulated database failure on pos-bad');
      }
      return originalEq(field, value);
    };
    return query;
  };

  t.mock.module('@/lib/supabase/server', { exports: { createServiceClient: () => supabase } });
  const { monitorPositions } = await import(`./trade-monitor.ts?case=${7}`);

  const result = await monitorPositions('user-1');

  assert.equal(result.positions_checked, 2);
  assert.equal(
    result.actions_taken.some((a: { position_id: string; action: string }) => a.position_id === 'pos-good' && a.action === 'close_sl'),
    true,
    'the good position must still be processed despite the bad one',
  );
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /pos-bad/);
  assert.match(result.errors[0], /simulated database failure/);
});
