// Exact T08 migration and T1 transports against private persistent PGlite.
// Real local Stripe HMAC; simulated business effects; no provider network I/O.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, chmod, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { PGlite } from '../../../tests/paper/node_modules/@electric-sql/pglite/dist/index.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const here = fileURLToPath(new URL('.', import.meta.url));
const requireInstalled = createRequire(path.join(root, 'package.json'));
const Stripe = requireInstalled('stripe');
const provider = new Stripe('sk_test_SYNTHETIC_LOCAL_ONLY');
const webhookSecret = 'whsec_SYNTHETIC_LEDGER_LOCAL_ONLY';
const internalSecret = 'SYNTHETIC_INTERNAL_LOCAL_ONLY';
const migrationPath = 'supabase/migrations/20261020170000_stripe_webhook_ledger.sql';
const migration = await readFile(path.join(root, migrationPath), 'utf8');
const sources = { [migrationPath]: createHash('sha256').update(migration).digest('hex') };
const directory = await mkdtemp(path.join(tmpdir(), 'midas-t1-stripe-ledger-pglite-'));
await chmod(directory, 0o700);
const dataPath = path.join(directory, 'data');
const results = [];
let db;
let networkCalls = 0;
let businessCalls = 0;
let handlerFailure = false;
globalThis.fetch = async () => { networkCalls++; throw new Error('NETWORK_FORBIDDEN'); };
const token = '11111111-1111-4111-8111-111111111111';
const wrongToken = '22222222-2222-4222-8222-222222222222';
const digest = 'a'.repeat(64);
const rpcParameters = {
  claim_stripe_webhook_event: ['p_event_id', 'p_event_type', 'p_object_id', 'p_payload_sha256', 'p_claim_token'],
  complete_stripe_webhook_event: ['p_event_id', 'p_claim_token'],
  quarantine_stripe_webhook_event: ['p_event_id', 'p_claim_token', 'p_error_code'],
};
async function ledgerSqlCheck(name, action) {
  try { const evidence = await action(); results.push({ name, status: 'PASS', evidence: evidence ?? {} }); }
  catch (error) { results.push({ name, status: 'FAIL', error: error.message, code: error.code ?? null }); }
}
async function ledgerSqlRpc(name, args) {
  const keys = rpcParameters[name];
  assert.ok(keys, 'RPC_NOT_ALLOWED_IN_PROBE');
  await db.exec('SET ROLE service_role');
  try {
    const query = `SELECT midas.${name}(${keys.map((_, i) => `$${i + 1}`).join(',')}) AS result`;
    return { data: (await db.query(query, keys.map(key => args[key]))).rows[0].result, error: null };
  } catch (error) { return { data: null, error: { code: error.code } }; }
  finally { await db.exec('RESET ROLE'); }
}
const claimArgs = (id, change = {}) => ({ p_event_id: id, p_event_type: 'invoice.paid', p_object_id: 'in_fixture',
  p_payload_sha256: digest, p_claim_token: token, ...change });
const claim = async (id, change) => (await ledgerSqlRpc('claim_stripe_webhook_event', claimArgs(id, change))).data;
const complete = async (id, value = token) => (await ledgerSqlRpc('complete_stripe_webhook_event', {
  p_event_id: id, p_claim_token: value,
})).data;
const quarantine = async (id, value = token, error = 'FIXTURE_FAILURE') => (await ledgerSqlRpc('quarantine_stripe_webhook_event', {
  p_event_id: id, p_claim_token: value, p_error_code: error,
})).data;
const row = async id => (await db.query('SELECT * FROM midas.stripe_webhook_events WHERE event_id=$1', [id])).rows[0];
const handlerNames = ['handleCheckoutCompleted', 'handleInvoicePaid', 'handleInvoicePaymentFailed', 'handleChargeRefunded',
  'handleSubscriptionEvent', 'handleAccountUpdated', 'handleTransferCreated', 'handleTransferReversed', 'handlePayoutEvent'];
const handlers = Object.fromEntries(handlerNames.map(name => [name, async () => {
  businessCalls++;
  if (handlerFailure) throw new Error('SYNTHETIC_HANDLER_FAILURE');
}]));
const modules = new Map();
function ledgerSqlLoad(file) {
  if (modules.has(file)) return modules.get(file);
  const source = readFileSync(path.join(root, file), 'utf8');
  sources[file] = createHash('sha256').update(source).digest('hex');
  const exports = {};
  modules.set(file, exports);
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  vm.runInNewContext(code, {
    exports, Response,
    process: { env: { STRIPE_WEBHOOK_SECRET: webhookSecret, INTERNAL_WEBHOOK_SECRET: internalSecret } },
    require: specifier => {
      if (specifier === 'node:crypto') return requireInstalled(specifier);
      if (specifier === 'next/server') return { NextResponse: { json: (body, options) => Response.json(body, options) } };
      if (specifier === '@/lib/stripe/helpers') return { getStripe: () => provider, getAdminSupabase: () => ({ rpc: ledgerSqlRpc }) };
      if (/\/handlers-(?:payment|connect|subscription)$/.test(specifier)) return handlers;
      if (specifier.startsWith('@/')) return ledgerSqlLoad(`src/${specifier.slice(2)}.ts`);
      throw new Error(`UNEXPECTED_PROBE_IMPORT:${specifier}`);
    },
  }, { timeout: 1000 });
  return exports;
}
function ledgerSqlRequest(internal, event, options = {}) {
  const body = JSON.stringify(event);
  const signature = provider.webhooks.generateTestHeaderString({ payload: body, secret: webhookSecret });
  const headers = internal ? { 'x-internal-secret': internalSecret, 'x-stripe-signature': signature }
    : { 'stripe-signature': signature };
  return new Request(`https://synthetic.invalid/api/${internal ? 'internal/stripe-fulfillment' : 'stripe/webhook'}`, {
    method: 'POST', body, headers: { ...headers, ...options },
  });
}
const event = (id, type = 'invoice.paid') => ({ id, type, data: { object: { id: 'obj_fixture', metadata: { app: 'midas' } } } });
let fatal;
try {
  db = await PGlite.create(dataPath, { relaxedDurability: false });
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA midas; GRANT USAGE ON SCHEMA midas TO anon,authenticated,service_role;');
  await db.exec(migration);
  await ledgerSqlCheck('exact_migration_applies_with_rls_and_security_definer_search_path', async () => {
    const table = (await db.query("SELECT relrowsecurity FROM pg_class WHERE oid='midas.stripe_webhook_events'::regclass")).rows[0];
    assert.equal(table.relrowsecurity, true);
    const functions = (await db.query("SELECT proname,prosecdef,proconfig FROM pg_proc WHERE pronamespace='midas'::regnamespace ORDER BY proname")).rows;
    assert.equal(functions.length, 3);
    for (const fn of functions) { assert.equal(fn.prosecdef, true); assert.deepEqual(fn.proconfig, ['search_path=pg_catalog']); }
    return { functions: functions.map(fn => fn.proname), rls: true };
  });
  for (const role of ['anon', 'authenticated']) {
    await ledgerSqlCheck(`${role}_cannot_read_write_or_execute_ledger`, async () => {
      const codes = [];
      await db.exec(`SET ROLE ${role}`);
      try {
        for (const query of [
          'SELECT * FROM midas.stripe_webhook_events',
          'DELETE FROM midas.stripe_webhook_events',
          `SELECT midas.claim_stripe_webhook_event('evt_unauthorized','invoice.paid','obj','${digest}','${token}')`,
          `SELECT midas.complete_stripe_webhook_event('evt_unauthorized','${token}')`,
          `SELECT midas.quarantine_stripe_webhook_event('evt_unauthorized','${token}','failure')`,
        ]) {
          try { await db.query(query); assert.fail('UNEXPECTED_AUTHORIZATION'); }
          catch (error) { assert.equal(error.code, '42501'); codes.push(error.code); }
        }
      } finally { await db.exec('RESET ROLE'); }
      return { sqlstates: codes };
    });
  }
  await ledgerSqlCheck('service_claim_complete_duplicate_is_persistent', async () => {
    assert.equal(await claim('evt_completed'), 'claimed');
    assert.equal(await complete('evt_completed'), true);
    assert.equal(await claim('evt_completed'), 'completed');
    assert.equal(await complete('evt_completed'), false);
    return { status: (await row('evt_completed')).status };
  });
  await ledgerSqlCheck('wrong_claim_token_cannot_complete_or_quarantine', async () => {
    assert.equal(await claim('evt_token'), 'claimed');
    assert.equal(await complete('evt_token', wrongToken), false);
    assert.equal(await quarantine('evt_token', wrongToken), false);
    assert.equal((await row('evt_token')).status, 'processing');
  });
  await ledgerSqlCheck('same_event_id_conflicting_type_object_or_body_is_rejected', async () => {
    for (const change of [{ p_event_type: 'charge.refunded' }, { p_object_id: 'other' }, { p_payload_sha256: 'b'.repeat(64) }]) {
      assert.equal(await claim('evt_completed', change), 'conflict');
    }
    assert.equal((await row('evt_completed')).payload_sha256, digest);
  });
  await ledgerSqlCheck('fresh_processing_claim_is_not_reassigned', async () => {
    assert.equal(await claim('evt_token', { p_claim_token: wrongToken }), 'processing');
    assert.equal((await row('evt_token')).claim_token, token);
  });
  await ledgerSqlCheck('stale_processing_requires_manual_review_and_never_auto_replays', async () => {
    assert.equal(await claim('evt_stale'), 'claimed');
    await db.query("UPDATE midas.stripe_webhook_events SET claimed_at=now()-interval '16 minutes' WHERE event_id='evt_stale'");
    assert.equal(await claim('evt_stale'), 'manual_review');
    assert.equal(await claim('evt_stale'), 'manual_review');
    assert.equal(await complete('evt_stale'), false);
    assert.equal((await row('evt_stale')).error_code, 'STALE_PROCESSING');
  });
  await ledgerSqlCheck('quarantine_is_terminal_for_automatic_retries_and_bounds_error_text', async () => {
    assert.equal(await claim('evt_quarantine'), 'claimed');
    assert.equal(await quarantine('evt_quarantine', token, 'x'.repeat(200)), true);
    assert.equal((await row('evt_quarantine')).error_code.length, 80);
    assert.equal(await claim('evt_quarantine'), 'manual_review');
    assert.equal(await complete('evt_quarantine'), false);
  });
  await ledgerSqlCheck('invalid_or_missing_digest_never_creates_a_claim', async () => {
    assert.equal(await claim('evt_invalid', { p_payload_sha256: 'invalid' }), 'conflict');
    const response = await ledgerSqlRpc('claim_stripe_webhook_event', claimArgs('evt_null', { p_payload_sha256: null }));
    assert.equal(response.error.code, '23502');
    assert.equal(await row('evt_invalid'), undefined);
    assert.equal(await row('evt_null'), undefined);
  });
  await ledgerSqlCheck('migration_reapply_preserves_completed_and_manual_review_events', async () => {
    await db.exec(migration);
    assert.equal(await claim('evt_completed'), 'completed');
    assert.equal(await claim('evt_quarantine'), 'manual_review');
  });
  await ledgerSqlCheck('persistent_engine_reopen_preserves_ledger_no_crash_claim', async () => {
    await db.close();
    db = await PGlite.create(dataPath, { relaxedDurability: false });
    assert.equal(await claim('evt_completed'), 'completed');
    assert.equal(await claim('evt_stale'), 'manual_review');
    return { orderly_close_and_reopen: true, native_concurrency: false, crash_test: false };
  });
  const publicRoute = ledgerSqlLoad('src/app/api/stripe/webhook/route.ts');
  const internalRoute = ledgerSqlLoad('src/app/api/internal/stripe-fulfillment/route.ts');
  const routes = [publicRoute, internalRoute];
  await ledgerSqlCheck('both_transports_share_one_claim_for_all_12_supported_event_types', async () => {
    const types = ['checkout.session.completed', 'invoice.paid', 'invoice.payment_failed',
      'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
      'charge.refunded', 'account.updated', 'transfer.created', 'transfer.reversed', 'payout.paid', 'payout.failed'];
    for (const [index, type] of types.entries()) {
      const sample = event(`evt_transport_${index}`, type);
      const first = index % 2;
      const before = businessCalls;
      const a = await routes[first].POST(ledgerSqlRequest(Boolean(first), sample));
      const b = await routes[1 - first].POST(ledgerSqlRequest(!first, sample));
      assert.equal(a.status, 200); assert.deepEqual(await a.json(), { received: true });
      assert.equal(b.status, 200); assert.deepEqual(await b.json(), { received: true, duplicate: true });
      assert.equal(businessCalls - before, 1);
    }
    return { event_types: types.length, simulated_business_calls: types.length, transport_requests: types.length * 2 };
  });
  await ledgerSqlCheck('both_transports_fail_closed_for_processing_manual_review_and_payload_collision', async () => {
    for (const state of ['processing', 'manual_review', 'conflict']) {
      const sample = event(`evt_route_${state}`);
      const payload = createHash('sha256').update(JSON.stringify(sample)).digest('hex');
      const matching = { p_object_id: 'obj_fixture', p_payload_sha256: payload };
      assert.equal(await claim(sample.id, state === 'conflict' ? { ...matching, p_payload_sha256: digest } : matching), 'claimed');
      if (state === 'manual_review') assert.equal(await quarantine(sample.id), true);
      assert.equal(await claim(sample.id, matching), state);
      const before = businessCalls;
      for (const [index, route] of routes.entries()) {
        const response = await route.POST(ledgerSqlRequest(Boolean(index), sample));
        assert.equal(response.status, 500); assert.deepEqual(await response.json(), { error: 'Erreur interne' });
      }
      assert.equal(businessCalls, before);
    }
  });
  await ledgerSqlCheck('handler_failure_quarantines_once_across_public_and_internal', async () => {
    const sample = event('evt_failure'); const before = businessCalls;
    handlerFailure = true;
    try {
      for (const [index, route] of routes.entries()) {
        const response = await route.POST(ledgerSqlRequest(Boolean(index), sample));
        assert.equal(response.status, 500);
        assert.deepEqual(await response.json(), { error: 'Erreur interne' });
      }
    } finally { handlerFailure = false; }
    assert.equal(businessCalls - before, 1);
    assert.equal((await row('evt_failure')).status, 'manual_review');
  });
  await ledgerSqlCheck('real_local_hmac_and_internal_auth_fail_before_sql_or_business', async () => {
    const before = businessCalls;
    const sample = event('evt_invalid_auth');
    assert.equal((await publicRoute.POST(ledgerSqlRequest(false, sample, { 'stripe-signature': 'forged' }))).status, 400);
    assert.equal((await internalRoute.POST(ledgerSqlRequest(true, sample, { 'x-internal-secret': 'wrong' }))).status, 401);
    assert.equal(await row(sample.id), undefined); assert.equal(businessCalls, before);
  });
  await ledgerSqlCheck('other_app_and_unknown_events_do_not_enter_ledger', async () => {
    const before = businessCalls;
    for (const sample of [event('evt_unknown', 'unknown.fixture'), {
      id: 'evt_other_app', type: 'invoice.paid', data: { object: { id: 'other', metadata: { app: 'other' } } },
    }]) {
      for (const [index, route] of routes.entries()) assert.equal((await route.POST(ledgerSqlRequest(Boolean(index), sample))).status, 200);
      assert.equal(await row(sample.id), undefined);
    }
    assert.equal(businessCalls, before);
  });
  await ledgerSqlCheck('database_or_rpc_unavailable_prevents_business_dispatch', async () => {
    const before = businessCalls;
    await db.exec('ALTER FUNCTION midas.claim_stripe_webhook_event(text,text,text,text,uuid) RENAME TO unavailable_claim_fixture');
    try {
      for (const [index, route] of routes.entries()) {
        const response = await route.POST(ledgerSqlRequest(Boolean(index), event('evt_unavailable')));
        assert.equal(response.status, 500);
      }
    } finally {
      await db.exec('ALTER FUNCTION midas.unavailable_claim_fixture(text,text,text,text,uuid) RENAME TO claim_stripe_webhook_event');
    }
    assert.equal(businessCalls, before);
  });
} catch (error) { fatal = { error: error.message, code: error.code ?? null }; }
finally { if (db) await db.close(); }
const report = {
  status: fatal || results.some(result => result.status === 'FAIL') ? 'FAIL' : 'PASS',
  engine: 'PGlite PostgreSQL WASM, private persistent database',
  limits: ['No native PostgreSQL parallel-process concurrency', 'No WAL/crash or production restore qualification',
    'Handlers simulated; no real Stripe payment or trading order', 'No fallback image built or deployed'],
  results, fatal: fatal ?? null, sources, directory, network_calls: networkCalls,
  simulated_business_calls: businessCalls, real_financial_orders: 0,
};
await writeFile(path.join(here, 'ledger-sql-results.json'), JSON.stringify(report, null, 2) + '\n');
process.stdout.write(JSON.stringify({ status: report.status, checks: results.length, passed: results.filter(result => result.status === 'PASS').length,
  failed: results.filter(result => result.status === 'FAIL').length, fatal: report.fatal, network_calls: networkCalls }) + '\n');
if (report.status !== 'PASS') process.exitCode = 1;
