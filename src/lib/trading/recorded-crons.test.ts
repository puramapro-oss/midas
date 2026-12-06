import test from 'node:test';
import assert from 'node:assert/strict';
// Test-only JavaScript source harness.
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';

function setup(mode = 'ok') {
  const sent: { html: string; attachments: { content: string }[] }[] = [];
  const stored: { data: Record<string, unknown> }[] = [];
  const profile = { id: 'owner', email: 'synthetic@example.test', full_name: '<b>&"', plan: 'ultra' };
  let table = '', offset = 0;
  const query = { select() { return this; }, in() { return this; }, eq() { return this; }, lte() { return this; }, gte() { return this; }, lt() { return this; }, order() { return this; }, limit() { return this; },
    range(from: number) { offset = from; return this; },
    abortSignal() {
      if (table === 'profiles') return Promise.resolve(mode === 'profiles-error' ? { data: null, count: null, error: {} } :
        { data: offset ? [] : [profile], count: mode === 'profiles-partial' ? 2 : 1, error: null });
      if (table === 'trades') return Promise.resolve(mode === 'history-error' ? { data: null, count: null, error: {} } : { data: [], count: 0, error: null });
      return Promise.resolve(mode === 'signals-error' ? { data: null, error: {}, count: null } :
        { data: Array.from({ length: mode === 'signals-partial' ? 99 : 100 }, (_, id) => ({ id, pair: 'BTC/USDT' })), count: 120, error: null });
    },
    upsert(value: { data: Record<string, unknown> }) { stored.push(value); return Promise.resolve({ error: mode === 'storage-error' ? {} : null }); },
  };
  const db = { from(name: string) { table = name; offset = 0; return query; } };
  class FakeResend {
    emails = { send: async (value: typeof sent[number]) => { sent.push(value); return mode === 'delivery-error' ? { data: null, error: {} } : { data: { id: 'synthetic-only' }, error: null }; } };
  }
  const load = sourceLoader({ 'next/server': { NextResponse: TestResponse }, '@supabase/supabase-js': { createClient: () => db },
    resend: { Resend: FakeResend }, '@/lib/cron-auth': { assertCronAuth: () => mode === 'unauthorized' ? TestResponse.json({}, { status: 401 }) : null } },
  mode === 'missing-delivery' ? {} : { RESEND_API_KEY: 'synthetic-test-only' });
  return { load, sent, stored };
}
test('weekly PDF cron refuses incomplete recipients before producing or sending a report', async () => {
  for (const mode of ['profiles-error', 'profiles-partial', 'missing-delivery', 'unauthorized']) {
    const s = setup(mode); const response = await s.load('src/app/api/cron/weekly-pdf-report/route.ts').GET(new Request('https://local.test/'));
    assert.equal(response.status, mode === 'unauthorized' ? 401 : 503); assert.equal(s.sent.length, 0);
  }
});
test('weekly PDF cron does not count failed history or delivery as success', async () => {
  for (const mode of ['history-error', 'delivery-error']) {
    const s = setup(mode); const response = await s.load('src/app/api/cron/weekly-pdf-report/route.ts').GET(new Request('https://local.test/'));
    assert.equal(response.status, 503); const body = await response.json();
    assert.equal(body.sent, 0); assert.equal(body.failed, 1); assert.equal(body.retrySafe, false);
    assert.equal(s.sent.length, mode === 'history-error' ? 0 : 1);
  }
});
test('weekly PDF cron produces a real PDF and escapes HTML with delivery stubbed', async () => {
  const s = setup(); const response = await s.load('src/app/api/cron/weekly-pdf-report/route.ts').GET(new Request('https://local.test/'));
  assert.equal(response.status, 200); assert.equal((await response.json()).sent, 1);
  assert(s.sent[0].html.includes('&lt;b&gt;&amp;&quot;')); assert(!s.sent[0].html.includes('<b>'));
  assert.equal(Buffer.from(s.sent[0].attachments[0].content, 'base64').subarray(0, 5).toString(), '%PDF-');
});
test('weekly backtest cron explicitly labels its 100-row sample of 120 signals as inventory', async () => {
  const s = setup(); const response = await s.load('src/app/api/cron/weekly-backtest/route.ts').GET(new Request('https://local.test/'));
  assert.equal(response.status, 200); const body = await response.json();
  assert.equal(body.status, 'inventory_only'); assert.equal(body.backtest_executed, false); assert.equal(body.performance_available, false);
  assert.equal(body.total_signals, 120); assert.equal(body.sampled_signals, 100); assert.equal(body.truncated, true);
  assert.deepEqual(s.stored[0].data, body);
});
test('weekly inventory cron refuses failed, partial or unpersisted reads', async () => {
  for (const mode of ['signals-error', 'signals-partial', 'storage-error']) {
    const s = setup(mode); const response = await s.load('src/app/api/cron/weekly-backtest/route.ts').GET(new Request('https://local.test/'));
    assert.equal(response.status, 503); assert.equal((await response.json()).code, 'INVENTORY_UNAVAILABLE');
    assert.equal(s.stored.length, mode === 'storage-error' ? 1 : 0);
  }
});
