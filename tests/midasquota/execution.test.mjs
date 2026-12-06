// Executes working-tree sources; only external IO and named boundaries are
// substituted. Validation, receipt parsing, risk gates and limits remain real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestResponse } from '../../audits/midas-t4-20261012/source-loader.mjs';
import { paperFailure } from '../../src/lib/trading/paper-outcome.ts';
import { paperRequest } from '../../src/lib/trading/paper-validation.ts';
import { operationId, options, decision, freshDecision, receipt, guards, source, db, paper, executor, riskEvidence, simulation } from './execution-fixtures.mjs';

test('control: atomic paper execution returns its persisted ID and recorded audit', async () => {
  const calls = [];
  const m = paper(state => { calls.push(state); return { data: receipt(), error: null }; });
  const result = await m.executePaperTrade(decision, 'user-1', options);
  assert.equal(result.trade_id, 'paper-1');
  assert.equal(result.state, 'paper_executed');
  assert.equal(result.audit_status, 'recorded');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].rpc, 'midas_execute_paper_trade');
  assert.deepEqual(calls[0].args, { p_user_id: 'user-1', p_operation_id: operationId, p_decision: decision,
    p_quote_amount: null, p_daily_limit: 4, p_max_positions: 5 });
});
for (const failure of ['no-row', 'missing-id', 'missing-audit', 'capital-unavailable', 'quota', 'missing-rpc']) {
  test('atomic persistence fails closed without fallback on ' + failure, async () => {
    const calls = [];
    const m = paper(state => {
      calls.push(state);
      if (failure === 'no-row') return { data: null, error: null };
      if (failure === 'missing-id') return { data: { ...receipt(), trade_id: null }, error: null };
      if (failure === 'missing-audit') return { data: { ...receipt(), audit_status: 'unknown' }, error: null };
      return { data: null, error: { code: failure === 'missing-rpc' ? 'PGRST202' : 'P0001', message: failure } };
    });
    const result = await m.executePaperTrade(decision, 'user-1', options);
    assert.equal(result.success, false);
    assert.equal(result.trade_id, null);
    assert.equal(result.operation_id, operationId);
    assert.equal(result.state, 'reconciliation_required');
    assert.equal(result.audit_status, 'unknown');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].rpc, 'midas_execute_paper_trade', 'no direct insert or read fallback');
  });
}
test('paper rejects a missing operation UUID and NaN quote before persistence', async () => {
  let calls = 0;
  const m = paper(() => { calls++; return { data: receipt() }; });
  for (const input of [undefined, { ...options, quoteAmount: NaN }]) {
    const result = await m.executePaperTrade(decision, 'user-1', input);
    assert.equal(result.success, false);
    assert.equal(result.state, 'not_executed');
    assert.equal(result.audit_status, 'not_recorded');
  }
  assert.equal(calls, 0);
});
test('control: fresh complete evidence passes the real Shield', async () => {
  const result = await simulation().simulate(freshDecision(), 'user-1');
  assert.deepEqual(result.reasons, []);
  assert.equal(result.passed, true);
  assert.equal(result.quote_amount, 100);
});
for (const failTable of ['trading_settings', 'open', 'closed']) {
  test('simulation fails closed on unavailable ' + failTable, async () => {
    const m = simulation(state => {
      const status = state.filters.find(f => f[0] === 'eq' && f[1] === 'status')?.[2];
      return state.table === failTable || status === failTable
        ? { data: null, error: { message: 'read failed' } } : riskEvidence(state);
    });
    const result = await m.simulate(freshDecision(), 'user-1');
    assert.equal(result.passed, false);
    assert.equal(result.shield_passed, false);
    assert.deepEqual(result.reasons, [failTable === 'trading_settings'
      ? 'Profile or trading settings unavailable' : 'Position or loss history unavailable or incomplete']);
  });
}
for (const failure of ['count-error', 'count-null', 'truncated', 'invalid-pnl', 'invalid-limit']) {
  test('Shield rejects ' + failure + ' risk evidence for the expected reason', async () => {
    const m = simulation(state => {
      if (state.table === 'trading_settings' && failure === 'invalid-limit') {
        return { data: { paper_capital: 10000, daily_loss_limit_usd: NaN } };
      }
      const closed = state.filters.some(f => f[0] === 'eq' && f[1] === 'status' && f[2] === 'closed');
      if (closed) {
        if (failure === 'count-error') return { data: [], error: { message: 'count unavailable' } };
        if (failure === 'count-null') return { data: [], count: null };
        if (failure === 'truncated') return { data: [], count: 1001 };
        if (failure === 'invalid-pnl') return { data: [{ pnl: 'NaN', fees: 0, pnl_basis: 'net',
          created_at: new Date(Date.now() - 1000).toISOString(), closed_at: new Date().toISOString() }] };
      }
      return riskEvidence(state);
    });
    const result = await m.simulate(freshDecision(), 'user-1');
    assert.equal(result.passed, false);
    assert.equal(result.shield_passed, false);
    assert.deepEqual(result.reasons, [failure === 'invalid-limit'
      ? 'Invalid paper capital or quote amount' : 'Position or loss history unavailable or incomplete']);
  });
}
test('executor presents explicit quote amount to risk validation', async () => {
  let shieldArgs;
  const m = executor({ './pre-trade-simulation': { simulate: async (...args) => {
    shieldArgs = args; return { passed: true };
  } } });
  assert.equal((await m.executeTrade(decision, 'user-1', { ...options, quoteAmount: 5000 })).success, true);
  assert.deepEqual(shieldArgs, [decision, 'user-1', 5000]);
});
for (const quoteAmount of [90, undefined]) {
  test('executor preserves original ' + (quoteAmount ?? 'omitted') + ' quote intent for SQL admission and replay', async () => {
    let persisted;
    const input = { ...options, ...(quoteAmount === undefined ? {} : { quoteAmount }) };
    const m = executor({
      './pre-trade-simulation': { simulate: async () => ({ passed: true, quote_amount: 100 }) },
      './paper-trading-engine': { findPaperExecution: async () => null, executePaperTrade: async (...args) => {
        persisted = args; return receipt();
      } },
    });
    assert.equal((await m.executeTrade(decision, 'user-1', input)).success, true);
    // SQL recomputes sizing and enforces account/plan bounds under lock; those
    // database invariants are exercised by tests/paper/atomic.test.mjs.
    assert.deepEqual(persisted, [decision, 'user-1', input]);
    assert.equal(Object.hasOwn(persisted[2], 'quoteAmount'), quoteAmount !== undefined);
  });
}
test('executor never logs paper_executed or releases pair protection for an unknown commit', async () => {
  const actions = []; let clear = 0; let release = 0;
  const m = executor({
    '@/lib/supabase/server': { createServiceClient: () => db(state => { actions.push(state.patch?.action); return { error: null }; }) },
    './paper-trading-engine': { findPaperExecution: async () => null,
      executePaperTrade: async () => paperFailure('insert unconfirmed', operationId, true) },
    './idempotency': { ...guards, clearIdempotency: async () => { clear++; }, releaseUserDecisionLock: async () => { release++; } },
  });
  const result = await m.executeTrade(decision, 'user-1', options);
  assert.equal(result.success, false);
  assert.equal(result.state, 'reconciliation_required');
  assert.equal(result.audit_status, 'unknown');
  assert.deepEqual(actions, []);
  assert.equal(clear, 0);
  assert.equal(release, 1);
});
test('atomic recorded receipt survives without a second client-side audit write', async () => {
  let writes = 0;
  const m = executor({ '@/lib/supabase/server': { createServiceClient: () => db(() => {
    writes++; throw new Error('synthetic audit transport failure');
  }) } });
  const result = await m.executeTrade(decision, 'user-1', options);
  assert.equal(result.trade_id, 'paper-1');
  assert.equal(result.audit_status, 'recorded');
  assert.equal(writes, 0, 'trade and audit already belong to the atomic receipt');
});
test('full real Shield and paper pipeline rejects oversized quote before any RPC and records its block', async () => {
  const writes = []; let rpcs = 0; let clear = 0;
  const respond = state => {
    if (state.rpc) { rpcs++; return { data: receipt() }; }
    if (state.patch) { writes.push(state); return { error: null }; }
    return riskEvidence(state);
  };
  const m = executor({
    '@/lib/supabase/server': { createServiceClient: () => db(respond) },
    './pre-trade-simulation': simulation(respond),
    './paper-trading-engine': paper(respond),
    './idempotency': { ...guards, clearIdempotency: async () => { clear++; } },
  });
  const result = await m.executeTrade(freshDecision(), 'user-1', { ...options, quoteAmount: 5000 });
  assert.equal(result.success, false);
  assert.equal(result.state, 'not_executed');
  assert.match(result.error, /L1 Position Sizing.*50\.00% exceeds max 2%/);
  assert.doesNotMatch(result.error, /unavailable|stale|Invalid/);
  assert.equal(rpcs, 0);
  assert.equal(clear, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].table, 'trade_audit_logs');
  assert.equal(writes[0].patch.action, 'blocked_by_simulation');
});
for (const scenario of ['confirmed', 'different-request', 'pending', 'lookup-error']) {
  test('durable replay ' + scenario + ' never re-enters admission or consumes quota', async () => {
    const reads = []; let downstream = 0;
    const original = freshDecision();
    const stored = { execution_mode: 'paper', request_payload: paperRequest(original, undefined),
      exchange_response: receipt(), status: scenario === 'pending' ? 'pending' : 'confirmed' };
    if (scenario === 'different-request') stored.request_payload = paperRequest({ ...original, pair: 'ETH/USDT' }, undefined);
    const m = executor({
      './paper-trading-engine': paper(state => {
        reads.push(state);
        return scenario === 'lookup-error' ? { data: null, error: { message: 'read failed' } } : { data: stored };
      }),
      './pre-trade-simulation': { simulate: async () => { downstream++; throw new Error('must not simulate replay'); } },
      './idempotency': { ...guards, checkIdempotency: async () => { downstream++; return false; } },
    });
    const result = await m.executeTrade(original, 'user-1', options);
    assert.equal(downstream, 0);
    assert.equal(reads.length, 1);
    assert.equal(reads[0].table, 'trade_execution_intents');
    assert.ok(reads[0].filters.some(f => f[0] === 'eq' && f[1] === 'user_id' && f[2] === 'user-1'));
    assert.ok(reads[0].filters.some(f => f[0] === 'eq' && f[1] === 'idempotency_key' && f[2] === operationId));
    assert.equal(result.success, scenario === 'confirmed');
    assert.equal(result.operation_id, operationId);
    if (scenario === 'confirmed') { assert.equal(result.replayed, true); assert.equal(result.trade_id, 'paper-1'); }
    else assert.equal(result.state, scenario === 'different-request' ? 'not_executed' : 'reconciliation_required');
  });
}

for (const isPaperTrade of [true, false]) {
  test('legacy execution boundary remains NIYAMA 403 for isPaperTrade=' + isPaperTrade, async () => {
    let io = 0;
    const forbidden = () => { io++; throw new Error('NIYAMA must not reach IO'); };
    const m = source('src/app/api/trade/execute/route.ts', {
      'next/server': { NextResponse: TestResponse },
      '@supabase/ssr': { createServerClient: forbidden },
      '@/lib/trading/trade-executor': { executeTrade: forbidden },
    });
    const response = await m.POST(new Request('http://localhost/test', { method: 'POST', body: JSON.stringify({ isPaperTrade }) }));
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, 'EDUCATION_ONLY');
    assert.equal(io, 0);
  });
}
const routeBody = { operation_id: operationId, pair: 'BTC/USDT', side: 'buy', quoteAmount: 100, stopLossPct: 2, takeProfitPct: 4 };
for (const scenario of ['unauthenticated', 'real-order', 'profile-error', 'rate-limit', 'quota', 'no-id', 'audit-unknown', 'success', 'replay']) {
  test('canonical paper HTTP boundary: ' + scenario, async () => {
    let executions = 0; let reads = 0;
    const client = db(state => {
      reads++;
      assert.equal(state.table, 'profiles');
      return scenario === 'profile-error' ? { data: null, error: { message: 'unavailable' } } : { data: { plan: 'free' } };
    });
    client.auth = { getUser: async () => ({ data: { user: scenario === 'unauthenticated' ? null : { id: 'user-1' } } }) };
    const m = source('src/app/api/paper/trades/route.ts', {
      'next/server': { NextResponse: TestResponse },
      'next/headers': { cookies: async () => ({ getAll: () => [] }) },
      '@/lib/supabase/request-client': { createReadOnlyServerClient: () => client },
      '@/lib/utils/rate-limiter': { checkRateLimit: async () => ({ allowed: scenario !== 'rate-limit' }) },
      '@/lib/trading/paper-manual': { executeManualPaperTrade: async (input, user) => {
        executions++; assert.deepEqual(input, routeBody); assert.equal(user, 'user-1');
        if (scenario === 'quota') return paperFailure('quota exhausted', operationId);
        return { ...receipt(), ...(scenario === 'no-id' ? { trade_id: null } : {}),
          ...(scenario === 'audit-unknown' ? { audit_status: 'unknown' } : {}), ...(scenario === 'replay' ? { replayed: true } : {}) };
      } },
    });
    const response = await m.POST(new Request('http://localhost/test', { method: 'POST',
      body: JSON.stringify({ ...routeBody, ...(scenario === 'real-order' ? { isPaperTrade: false } : {}) }) }));
    assert.equal(response.status, { unauthenticated: 401, 'real-order': 400, 'profile-error': 503,
      'rate-limit': 429, quota: 409, 'no-id': 503, 'audit-unknown': 503, success: 201, replay: 200 }[scenario]);
    const body = await response.json();
    if (['unauthenticated', 'real-order'].includes(scenario)) assert.equal(reads, 0);
    if (['unauthenticated', 'real-order', 'profile-error', 'rate-limit'].includes(scenario)) assert.equal(executions, 0);
    else assert.equal(executions, 1);
    if (['success', 'replay'].includes(scenario)) {
      assert.equal(body.trade_id, 'paper-1'); assert.equal(body.audit_status, 'recorded');
    } else if (!['unauthenticated', 'real-order'].includes(scenario)) {
      assert.equal(body.success, false); assert.equal(body.operation_id, operationId);
      assert.equal(body.state, scenario === 'quota' ? 'not_executed' : 'reconciliation_required');
    }
  });
}

test('control: reset rejects missing credentials without database access', async () => {
  const m = source('src/app/api/cron/reset-counters/route.ts', {
    'next/server': { NextResponse: TestResponse },
    '@supabase/supabase-js': { createClient: () => { throw new Error('must not reach database'); } },
  });
  assert.equal((await m.GET(new Request('http://localhost/test'))).status, 401);
});
test('reset never reopens unexpired trade quota after filtered reset failure', async () => {
  let writes = 0; let used = 4;
  const m = source('src/app/api/cron/reset-counters/route.ts', {
    'next/server': { NextResponse: TestResponse },
    '@supabase/supabase-js': { createClient: () => db(state => {
      writes++;
      if (state.filters.some(f => f[0] === 'lt')) return { data: null, error: { message: 'synthetic timeout' } };
      used = state.patch.daily_trades_used;
      return { data: [{ id: 'unexpired-user' }], error: null };
    }) },
  }, { CRON_SECRET: 'synthetic-local-test-only' });
  const response = await m.GET(new Request('http://localhost/test', { headers: { authorization: 'Bearer synthetic-local-test-only' } }));
  assert.equal(response.status, 500);
  assert.equal(used, 4);
  assert.equal(writes, 1, 'no broad fallback after an expiry-filtered failure');
});
test('cron uses independent expiry predicates for questions and trades', async () => {
  const writes = [];
  const m = source('src/app/api/cron/reset-counters/route.ts', {
    'next/server': { NextResponse: TestResponse },
    '@supabase/supabase-js': { createClient: () => db(state => { writes.push(state); return { data: [{ id: 'same' }] }; }) },
  }, { CRON_SECRET: 'synthetic-local-test-only' });
  const response = await m.GET(new Request('http://localhost/test', { headers: { authorization: 'Bearer synthetic-local-test-only' } }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).updated, 1);
  assert.equal(writes.length, 2);
  for (const [i, counter] of ['questions', 'trades'].entries()) {
    assert.ok(writes[i].filters.some(f => f[0] === 'lt' && f[1] === 'daily_' + counter + '_reset_at'));
    assert.deepEqual(Object.keys(writes[i].patch).sort(), ['daily_' + counter + '_reset_at', 'daily_' + counter + '_used']);
  }
});
