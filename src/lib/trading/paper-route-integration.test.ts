import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';
import { paperFailure } from './paper-outcome.ts';

const operation = '11111111-1111-4111-8111-111111111111';
const intent = { operation_id: operation, pair: 'BTC/USDT', side: 'buy', quoteAmount: 100, stopLossPct: 1, takeProfitPct: 2 };
const receipt = { ...paperFailure('', operation), success: true, trade_id: '22222222-2222-4222-8222-222222222222', executed_price: 100, executed_quantity: 1,
  error: null, state: 'paper_executed', audit_status: 'recorded' };
function setup(result: unknown = receipt, mode = 'ok') {
  const calls: unknown[][] = [];
  const query = { select: () => query, eq: () => query, single: async () => ({ data: { plan: 'free' }, error: mode === 'profile' ? {} : null }) };
  const db = { auth: { getUser: async () => ({ data: { user: mode === 'anon' ? null : { id: 'owner' } }, error: mode === 'expired' ? {} : null }) },
    from: (table: string) => { assert.equal(table, 'profiles', 'route must never directly insert trades'); return query; } };
  const route = sourceLoader({ 'next/server': { NextResponse: TestResponse }, 'next/headers': { cookies: async () => ({ getAll: () => [] }) },
    '@/lib/supabase/request-client': { createReadOnlyServerClient: () => db }, '@/lib/utils/rate-limiter': { checkRateLimit: async () => ({ allowed: mode !== 'throttle' }) },
    '@/lib/trading/paper-manual': { executeManualPaperTrade: async (...args: unknown[]) => { calls.push(args); if (mode === 'throw') throw new Error('PRIVATE_DB'); return result; } } })('src/app/api/paper/trades/route.ts');
  return { calls, post: (body: unknown = intent) => route.POST(new Request('https://local.test/api/paper/trades', { method: 'POST', body: JSON.stringify(body) })) };
}
test('paper POST binds caller identity and returns only a valid durable receipt', async () => {
  const { calls, post } = setup(); const response = await post();
  assert.equal(response.status, 201); assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal((await response.json()).operation_id, operation); assert.deepEqual(calls, [[intent, 'owner']]);
  assert.equal((await setup({ ...receipt, replayed: true }).post()).status, 200);
});
test('paper POST canonicalizes uppercase UUIDs before execution and receipt comparison', async () => {
  const canonical = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  for (const replayed of [false, true]) {
    const run = setup({ ...receipt, operation_id: canonical, order_id: `PAPER-${canonical}`, replayed });
    const response = await run.post({ ...intent, operation_id: canonical.toUpperCase() });
    assert.equal(response.status, replayed ? 200 : 201);
    assert.equal((await response.json()).operation_id, canonical);
    assert.deepEqual(run.calls, [[{ ...intent, operation_id: canonical }, 'owner']]);
  }
});
test('paper POST denies expired/absent identity, bad intent, quota/profile unavailability before execution', async () => {
  for (const [mode, status] of [['anon',401],['expired',401],['profile',503],['throttle',429]] as const) {
    const run = setup(receipt, mode); const response = await run.post(); assert.equal(response.status, status); assert.equal(run.calls.length, 0);
    if (mode === 'profile' || mode === 'throttle') assert.equal((await response.json()).state, 'reconciliation_required', 'a retry may concern an already committed operation');
  }
  for (const invalid of [{ ...intent, operation_id: undefined }, { ...intent, user_id: 'other' }, { ...intent, stopLossPct: undefined }, { ...intent, takeProfitPct: 1 }, { ...intent, quoteAmount: -1 }, { ...intent, pair: 'USDT/USDT' }]) {
    const run = setup(); assert.equal((await run.post(invalid)).status, 400); assert.equal(run.calls.length, 0);
  }
});
test('paper POST keeps uncertainty and sanitizes failures instead of confirming an empty 200', async () => {
  for (const [value, mode] of [[{},'ok'], [{ ...receipt, operation_id: 'wrong' },'ok'], [receipt,'throw'], [paperFailure('PRIVATE_DB', operation, true),'ok']] as const) {
    const response = await setup(value, mode).post(); assert.equal(response.status, 503);
    const body = await response.json(); assert.equal(body.state, 'reconciliation_required'); assert.equal(body.operation_id, operation);
    assert.equal(JSON.stringify(body).includes('PRIVATE_DB'), false);
  }
  assert.equal((await setup(paperFailure('rejected', operation)).post()).status, 409);
});
