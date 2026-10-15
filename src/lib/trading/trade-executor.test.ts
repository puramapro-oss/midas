import { test } from 'node:test';
import assert from 'node:assert/strict';

/*
 * TRADE EXECUTOR — decision lifecycle, idempotency, audit trail
 *
 * Target: executeTrade (src/lib/trading/trade-executor.ts)
 *
 * Invariants:
 * 1. A decision blocked by pre-trade simulation never reaches paper execution.
 * 2. Blocked simulation is audited here; SQL owns successful atomic auditing.
 * 3. A duplicate submission (double-click, client retry after timeout) for
 *    the same (user, pair, side) is rejected before simulation even runs,
 *    and never calls executePaperTrade twice for one intent.
 * 4. A failed simulation or a thrown error clears the idempotency lock so
 *    a legitimate retry is not permanently stuck.
 * 5. A successful execution keeps the idempotency lock held (no clear).
 *
 * node --experimental-test-module-mocks notes (see idempotency.test.ts for
 * the full writeup): each test uses t.mock.module (test-scoped, auto
 * restored) and re-imports './trade-executor.ts?case=N' with a unique query
 * string, because a plain re-import of the same specifier returns Node's
 * cached module instance still bound to a PREVIOUS test's mocks — a subtle
 * false-positive trap, not just a "No test suite found" style hard failure.
 */

function baseDecision(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    action: 'buy',
    pair: 'BTC/USDT',
    composite_score: 0.8,
    confidence: 0.75,
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_pct: 2,
    strategy: 'test-strategy',
    reasoning: 'test',
    agent_results: [],
    risk_reward_ratio: 2,
    approved_by_shield: true,
    ...overrides,
  };
}

function mockSupabase() {
  const inserted: Record<string, unknown>[] = [];
  return {
    inserted,
    from(table: string) {
      return {
        insert: async (row: Record<string, unknown>) => {
          inserted.push({ table, ...row });
          return { data: null, error: null };
        },
      };
    },
  };
}

test('a decision blocked by simulation never reaches paper execution, and clears the lock', async (t) => {
  const supabase = mockSupabase();
  let paperExecuted = false;
  let cleared = false;

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => ({ passed: false, reasons: ['L2 rejects a missing or zero stop loss'] }) },
  });
  t.mock.module('./paper-trading-engine', {
    namedExports: { findPaperExecution: async () => null, executePaperTrade: async () => { paperExecuted = true; throw new Error('must not be called'); } },
  });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => ({ duplicate: false, token: 'pair-token' }),
      clearIdempotency: async () => { cleared = true; },
      acquireUserDecisionLock: async () => 'decision-token',
      releaseUserDecisionLock: async () => {},
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${1}`);
  const result = await executeTrade(baseDecision(), 'user-1', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /Pre-trade simulation failed/);
  assert.equal(paperExecuted, false);
  assert.equal(cleared, true, 'a blocked simulation must release the idempotency lock for a legitimate retry');
  assert.equal(supabase.inserted.length, 1, 'exactly one audit row for the blocked attempt');
  assert.equal(supabase.inserted[0].action, 'blocked_by_simulation');
});

test('a passing simulation executes the paper trade and leaves the successful audit to atomic persistence', async (t) => {
  const supabase = mockSupabase();

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => ({ passed: true, reasons: [] }) },
  });
  t.mock.module('./paper-trading-engine', {
    namedExports: { findPaperExecution: async () => null,
      executePaperTrade: async () => ({
        success: true,
        trade_id: 'trade-1',
        order_id: 'PAPER-1',
        executed_price: 50010,
        executed_quantity: 0.01,
        fees: 0.5,
        slippage_pct: 0.02,
        is_paper: true,
        error: null,
        timestamp: Date.now(),
      }),
    },
  });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => ({ duplicate: false, token: 'pair-token' }),
      clearIdempotency: async () => { throw new Error('must not be called on success'); },
      acquireUserDecisionLock: async () => 'decision-token',
      releaseUserDecisionLock: async () => {},
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${2}`);
  const result = await executeTrade(baseDecision(), 'user-2', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(result.success, true);
  assert.equal(result.trade_id, 'trade-1');
  assert.equal(supabase.inserted.length, 0, 'successful audit belongs to the SQL transaction');
});

test('a duplicate submission is rejected before simulation runs, and never double-executes', async (t) => {
  const supabase = mockSupabase();
  let simulateCalls = 0;
  let paperCalls = 0;

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => { simulateCalls++; return { passed: true, reasons: [] }; } },
  });
  t.mock.module('./paper-trading-engine', {
    namedExports: { findPaperExecution: async () => null,
      executePaperTrade: async () => {
        paperCalls++;
        return {
          success: true, trade_id: 't', order_id: 'o', executed_price: 1, executed_quantity: 1,
          fees: 0, slippage_pct: 0, is_paper: true, error: null, timestamp: Date.now(),
        };
      },
    },
  });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => ({ duplicate: true, token: null }), // duplicate detected
      clearIdempotency: async () => {},
      acquireUserDecisionLock: async () => 'decision-token',
      releaseUserDecisionLock: async () => {},
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${3}`);
  const result = await executeTrade(baseDecision(), 'user-3', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /Duplicate or concurrent submission/);
  assert.equal(simulateCalls, 0, 'simulation must not run for a detected duplicate');
  assert.equal(paperCalls, 0, 'paper execution must not run for a detected duplicate');
  assert.equal(supabase.inserted.length, 0);
  assert.equal(result.state, 'reconciliation_required');
});

test('a hold decision is never subject to the idempotency gate (nothing to deduplicate)', async (t) => {
  const supabase = mockSupabase();
  let idempotencyChecked = false;

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => ({ passed: false, reasons: ['Decision action is "hold" — nothing to execute'] }) },
  });
  t.mock.module('./paper-trading-engine', { namedExports: { findPaperExecution: async () => null, executePaperTrade: async () => { throw new Error('unused'); } } });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => { idempotencyChecked = true; return { duplicate: false, token: 'pair-token' }; },
      clearIdempotency: async () => {},
      acquireUserDecisionLock: async () => 'decision-token',
      releaseUserDecisionLock: async () => {},
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${4}`);
  await executeTrade(baseDecision({ action: 'hold' }), 'user-4', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(idempotencyChecked, false);
});

test('a thrown error from the simulation pipeline clears the lock and returns a safe failure result', async (t) => {
  const supabase = mockSupabase();
  let cleared = false;

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => { throw new Error('boom: database unreachable'); } },
  });
  t.mock.module('./paper-trading-engine', { namedExports: { findPaperExecution: async () => null, executePaperTrade: async () => { throw new Error('unused'); } } });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => ({ duplicate: false, token: 'pair-token' }),
      clearIdempotency: async () => { cleared = true; },
      acquireUserDecisionLock: async () => 'decision-token',
      releaseUserDecisionLock: async () => {},
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${5}`);
  const result = await executeTrade(baseDecision(), 'user-5', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /Paper validation unavailable/);
  assert.equal(cleared, true);
});

test('an unconfirmed persistence result retains the pair guard for reconciliation', async (t) => {
  // paper-trading-engine.ts returns { success: false, ... } without throwing
  // in several real cases (invalid quantity, insert error...) — a distinct
  // code path from the thrown-error test above, and previously untested.
  const supabase = mockSupabase();
  let cleared = false;

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => ({ passed: true, reasons: [] }) },
  });
  t.mock.module('./paper-trading-engine', {
    namedExports: { findPaperExecution: async () => null,
      executePaperTrade: async () => ({
        success: false, trade_id: null, order_id: null, executed_price: 0, executed_quantity: 0,
        fees: 0, slippage_pct: 0, is_paper: true, error: 'Persistence unconfirmed', state: 'reconciliation_required', audit_status: 'unknown', timestamp: Date.now(),
      }),
    },
  });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => ({ duplicate: false, token: 'pair-token' }),
      clearIdempotency: async () => { cleared = true; },
      acquireUserDecisionLock: async () => 'decision-token',
      releaseUserDecisionLock: async () => {},
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${6}`);
  const result = await executeTrade(baseDecision(), 'user-6', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(result.success, false);
  assert.equal(result.state, 'reconciliation_required');
  assert.equal(cleared, false, 'an unconfirmed persistence attempt keeps its pair guard');
  assert.equal(supabase.inserted.length, 0);
});

test('checkIdempotency throwing (store outage) fails closed — never executes a trade', async (t) => {
  // If the idempotency store (Redis) is unreachable, checkIdempotency rejects
  // instead of resolving. The outer try/catch in executeTrade must treat this
  // the same as any other pre-execution failure: block the trade rather than
  // silently proceeding as if it were not a duplicate.
  const supabase = mockSupabase();
  let simulateCalls = 0;
  let paperCalls = 0;

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => { simulateCalls++; return { passed: true, reasons: [] }; } },
  });
  t.mock.module('./paper-trading-engine', {
    namedExports: { findPaperExecution: async () => null, executePaperTrade: async () => { paperCalls++; throw new Error('must not be called'); } },
  });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => { throw new Error('Redis unavailable'); },
      clearIdempotency: async () => {},
      acquireUserDecisionLock: async () => 'decision-token',
      releaseUserDecisionLock: async () => {},
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${7}`);
  const result = await executeTrade(baseDecision(), 'user-7', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /Paper validation unavailable/);
  assert.equal(simulateCalls, 0, 'simulation must not run when the idempotency check itself fails');
  assert.equal(paperCalls, 0, 'paper execution must not run when the idempotency check itself fails');
});

test('a concurrent decision for the SAME user (different pair) is rejected before simulation runs, and releases the idempotency slot', async (t) => {
  // Not a (user, pair, side) duplicate — checkIdempotency alone would let
  // this through. The per-user decision lock catches it instead: simulate()
  // reads a snapshot of open positions/exposure that this second decision
  // would otherwise evaluate concurrently with the first, which is exactly
  // how two individually-compliant decisions can jointly breach L8 total
  // exposure (see idempotency.ts::acquireUserDecisionLock).
  const supabase = mockSupabase();
  let simulateCalls = 0;
  let paperCalls = 0;
  let idempotencyCleared = false;

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => { simulateCalls++; return { passed: true, reasons: [] }; } },
  });
  t.mock.module('./paper-trading-engine', {
    namedExports: { findPaperExecution: async () => null, executePaperTrade: async () => { paperCalls++; throw new Error('must not be called'); } },
  });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => ({ duplicate: false, token: 'pair-token' }), // not a (pair, side) duplicate
      clearIdempotency: async () => { idempotencyCleared = true; },
      acquireUserDecisionLock: async () => null, // another decision for this user is already in flight
      releaseUserDecisionLock: async () => { throw new Error('must not be called — lock was never acquired'); },
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${8}`);
  const result = await executeTrade(baseDecision({ pair: 'ETH/USDT' }), 'user-8', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /Another decision is in progress/);
  assert.equal(simulateCalls, 0, 'simulation must not run while another decision for this user is in flight');
  assert.equal(paperCalls, 0, 'paper execution must not run while another decision for this user is in flight');
  assert.equal(idempotencyCleared, true, 'the (pair, side) slot this call acquired must be released so an immediate retry is not blocked 5 minutes');
});

test('the decision lock is released exactly once after a successful execution (no permanent hold)', async (t) => {
  const supabase = mockSupabase();
  let acquireCalls = 0;
  let releaseCalls = 0;

  t.mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => supabase } });
  t.mock.module('./pre-trade-simulation', {
    namedExports: { simulate: async () => ({ passed: true, reasons: [] }) },
  });
  t.mock.module('./paper-trading-engine', {
    namedExports: { findPaperExecution: async () => null,
      executePaperTrade: async () => ({
        success: true, trade_id: 't9', order_id: 'o9', executed_price: 1, executed_quantity: 1,
        fees: 0, slippage_pct: 0, is_paper: true, error: null, timestamp: Date.now(),
      }),
    },
  });
  t.mock.module('./idempotency', {
    namedExports: {
      checkIdempotency: async () => ({ duplicate: false, token: 'pair-token' }),
      clearIdempotency: async () => { throw new Error('must not be called on success'); },
      acquireUserDecisionLock: async () => { acquireCalls++; return 'decision-token'; },
      releaseUserDecisionLock: async () => { releaseCalls++; },
    },
  });

  const { executeTrade } = await import(`./trade-executor.ts?case=${9}`);
  const result = await executeTrade(baseDecision(), 'user-9', { operationId: 'abcdefab-cdef-4abc-8def-abcdefabcdef' });

  assert.equal(result.success, true);
  assert.equal(acquireCalls, 1);
  assert.equal(releaseCalls, 1, 'the lock must be released exactly once so the next legitimate decision for this user is not stuck');
});
