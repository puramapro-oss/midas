// No product mutation. Pinned Git blobs, real local Stripe HMAC, fictitious effects.
// Remote access is limited to the specifically authorized T1 disposable container.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const here = fileURLToPath(new URL('.', import.meta.url));
const requireInstalled = createRequire(path.join(root, 'package.json'));
const Stripe = requireInstalled('stripe');
const provider = new Stripe('sk_test_SYNTHETIC_T1_ROLLBACK_ONLY');
const webhookSecret = 'whsec_SYNTHETIC_T1_ROLLBACK_ONLY';
const internalSecret = 'SYNTHETIC_T1_INTERNAL_ONLY';
const releases = {
  candidate: 'ec8f1526d9c0a4673dc6836bd8135b24aa3348c3',
  fallback: '5cad23907f92c1321b2aedb5781a5c4fb79f830f',
};
const phase = process.argv[process.argv.indexOf('--phase') + 1];
assert.ok(['check-sources', 'seed', 'replay'].includes(phase), 'PHASE_REQUIRED');
const sshTarget = process.argv.includes('--ssh-target') ? process.argv[process.argv.indexOf('--ssh-target') + 1] : null;
if (phase !== 'check-sources') assert.match(sshTarget ?? '', /^[a-zA-Z0-9_.@-]+$/, 'EXPLICIT_SSH_TARGET_REQUIRED');
const database = phase === 'replay' ? 'restored' : 'qualification';
const container = 'midas-t1-ledger-native-20261021';
const prefix = 'evt_t1_transport_20261021_';
const token = '11111111-1111-4111-8111-111111111111';
const sourceHashes = {};
const checks = [];
const rpcObservations = [];
let sshCalls = 0;
let forbiddenProviderCalls = 0;
globalThis.fetch = async () => { forbiddenProviderCalls++; throw new Error('PROVIDER_NETWORK_FORBIDDEN'); };
const rpcParameters = {
  claim_stripe_webhook_event: ['p_event_id', 'p_event_type', 'p_object_id', 'p_payload_sha256', 'p_claim_token'],
  complete_stripe_webhook_event: ['p_event_id', 'p_claim_token'],
  quarantine_stripe_webhook_event: ['p_event_id', 'p_claim_token', 'p_error_code'],
};
const types = ['checkout.session.completed', 'invoice.paid', 'invoice.payment_failed',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'charge.refunded', 'account.updated', 'transfer.created', 'transfer.reversed', 'payout.paid', 'payout.failed'];
const literal = value => value === null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`;
const fixture = (suffix, type = 'invoice.paid') => ({ id: `${prefix}${suffix}`, type,
  data: { object: { id: `obj_t1_fixture_${suffix}`, metadata: { app: 'midas' } } } });

function t1RollbackNativeExecute(sql, role = 'postgres') {
  assert.notEqual(phase, 'check-sources', 'SSH_FORBIDDEN_IN_SOURCE_CHECK');
  assert.ok(['postgres', 'service_role'].includes(role));
  const remote = `docker exec -i --user postgres ${container} psql -X -qAt -v ON_ERROR_STOP=1 -h /tmp -U postgres -d ${database}`;
  sshCalls++;
  return execFileSync('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', sshTarget, remote], {
    input: `SET statement_timeout='10s'; SET lock_timeout='5s'; SET ROLE ${role};\n${sql};\n`,
    encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
}
function t1RollbackNativeQuery(sql, role = 'postgres') {
  return JSON.parse(t1RollbackNativeExecute(`SELECT coalesce(json_agg(t1_row),'[]'::json) FROM (${sql}) AS t1_row`, role));
}
async function t1RollbackNativeRpc(name, args) {
  const keys = rpcParameters[name];
  assert.ok(keys, 'RPC_NOT_ALLOWLISTED');
  try {
    const data = t1RollbackNativeQuery(`SELECT midas.${name}(${keys.map(key => literal(args[key])).join(',')}) AS result`, 'service_role')[0].result;
    rpcObservations.push({ name, event_id: args.p_event_id, result: data });
    return { data, error: null };
  } catch {
    rpcObservations.push({ name, event_id: args.p_event_id, result: 'NATIVE_SQL_ERROR' });
    return { data: null, error: { code: 'NATIVE_SQL_ERROR' } };
  }
}
async function t1RollbackCheck(name, action) {
  try { const evidence = await action(); checks.push({ name, status: 'PASS', evidence: evidence ?? {} }); }
  catch (error) { checks.push({ name, status: 'FAIL', error: error.message }); }
  process.stdout.write(`${checks.at(-1).status} ${name}\n`);
}
function t1RollbackReadSource(release, file) {
  const content = execFileSync('git', ['show', `${releases[release]}:${file}`], { cwd: root, encoding: 'utf8' });
  sourceHashes[`${release}:${file}`] = createHash('sha256').update(content).digest('hex');
  return content;
}
function t1RollbackLoadRelease(release, internal) {
  const modules = new Map();
  const context = { currentEvent: null, failAfterEffect: false };
  const names = ['handleCheckoutCompleted', 'handleInvoicePaid', 'handleInvoicePaymentFailed', 'handleChargeRefunded',
    'handleSubscriptionEvent', 'handleAccountUpdated', 'handleTransferCreated', 'handleTransferReversed', 'handlePayoutEvent'];
  const handlers = Object.fromEntries(names.map(name => [name, async () => {
    const sample = context.currentEvent;
    assert.ok(sample?.id.startsWith(prefix), 'NON_FIXTURE_EVENT_FORBIDDEN');
    t1RollbackNativeExecute(`INSERT INTO midas.t1_transport_effects(event_id,event_type,transport,release)
      VALUES (${literal(sample.id)},${literal(sample.type)},${literal(internal ? 'internal' : 'public')},${literal(release)})`);
    if (context.failAfterEffect) throw new Error('SYNTHETIC_FAILURE_AFTER_DURABLE_EFFECT');
  }]));
  function t1RollbackLoadModule(file) {
    if (modules.has(file)) return modules.get(file);
    const exports = {};
    modules.set(file, exports);
    const source = t1RollbackReadSource(release, file);
    const code = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
    } }).outputText;
    vm.runInNewContext(code, {
      exports, Response,
      process: { env: { STRIPE_WEBHOOK_SECRET: webhookSecret, INTERNAL_WEBHOOK_SECRET: internalSecret } },
      require: specifier => {
        if (specifier === 'node:crypto') return requireInstalled(specifier);
        if (specifier === 'next/server') return { NextResponse: { json: (body, options) => Response.json(body, options) } };
        if (specifier === '@/lib/stripe/helpers') return { getStripe: () => provider, getAdminSupabase: () => ({ rpc: t1RollbackNativeRpc }) };
        if (/\/handlers-(?:payment|connect|subscription)$/.test(specifier)) return handlers;
        if (specifier.startsWith('@/')) return t1RollbackLoadModule(`src/${specifier.slice(2)}.ts`);
        throw new Error(`UNEXPECTED_IMPORT:${specifier}`);
      },
    }, { timeout: 1000 });
    return exports;
  }
  const route = t1RollbackLoadModule(internal ? 'src/app/api/internal/stripe-fulfillment/route.ts' : 'src/app/api/stripe/webhook/route.ts');
  return { release, internal, context, route };
}
function t1RollbackRequest(internal, sample, headerOverrides = {}) {
  const body = JSON.stringify(sample);
  const signature = provider.webhooks.generateTestHeaderString({ payload: body, secret: webhookSecret });
  return new Request('https://synthetic.invalid/stripe-fixture', {
    method: 'POST', body,
    headers: { ...(internal ? { 'x-internal-secret': internalSecret, 'x-stripe-signature': signature }
      : { 'stripe-signature': signature }), ...headerOverrides },
  });
}
async function t1RollbackDispatch(target, sample, options = {}) {
  target.context.currentEvent = sample;
  target.context.failAfterEffect = options.failAfterEffect ?? false;
  const response = await target.route.POST(t1RollbackRequest(target.internal, sample, options.headers));
  return { status: response.status, body: await response.json() };
}
const count = id => Number(t1RollbackNativeQuery(`SELECT count(*) AS count FROM midas.t1_transport_effects WHERE event_id=${literal(id)}`)[0].count);
const state = id => t1RollbackNativeQuery(`SELECT status,error_code FROM midas.stripe_webhook_events WHERE event_id=${literal(id)}`)[0];
const rows = () => t1RollbackNativeQuery(`SELECT event_id,event_type,transport,release FROM midas.t1_transport_effects WHERE event_id LIKE ${literal(prefix + '%')} ORDER BY id`);
let fatal = null;
try {
  const routes = Object.keys(releases).flatMap(release => [false, true].map(internal => t1RollbackLoadRelease(release, internal)));
  const migrationPath = 'supabase/migrations/20261020170000_stripe_webhook_ledger.sql';
  assert.equal(t1RollbackReadSource('candidate', migrationPath), t1RollbackReadSource('fallback', migrationPath));
  for (const file of ['src/app/api/stripe/webhook/route.ts', 'src/app/api/internal/stripe-fulfillment/route.ts',
    'src/lib/stripe/webhook-ledger.ts', 'src/lib/stripe/event-scope.ts']) {
    assert.equal(sourceHashes[`candidate:${file}`], sourceHashes[`fallback:${file}`]);
  }
  if (phase === 'check-sources') {
    checks.push({ name: 'pinned_git_sources_compile_and_match_between_candidate_and_fallback', status: 'PASS' });
  } else {
    assert.equal(t1RollbackNativeQuery('SELECT current_database() AS database')[0].database, database);
    if (phase === 'seed') t1RollbackNativeExecute(readFileSync(path.join(here, 'fixture-table.sql'), 'utf8'));
    assert.equal(t1RollbackNativeQuery("SELECT to_regclass('midas.t1_transport_effects')::text AS name")[0].name, 'midas.t1_transport_effects');
    if (phase === 'seed') {
      assert.equal(rows().length, 0, 'FIXTURE_ALREADY_SEEDED_DO_NOT_RESET');
      assert.equal(Number(t1RollbackNativeQuery(`SELECT count(*) AS count FROM midas.stripe_webhook_events WHERE event_id LIKE ${literal(prefix + '%')}`)[0].count), 0, 'LEDGER_FIXTURE_ALREADY_SEEDED_DO_NOT_RESET');
      for (const [index, type] of types.entries()) {
        await t1RollbackCheck(`native_cross_release_transport_${type}`, async () => {
          const sample = fixture(`completed_${index}`, type);
          const first = index % routes.length;
          const initial = await t1RollbackDispatch(routes[first], sample);
          assert.deepEqual(initial, { status: 200, body: { received: true } });
          for (const target of routes) {
            const replay = await t1RollbackDispatch(target, sample);
            assert.deepEqual(replay, { status: 200, body: { received: true, duplicate: true } });
          }
          assert.equal(count(sample.id), 1); assert.equal(state(sample.id).status, 'completed');
          return { first_release: routes[first].release, first_transport: routes[first].internal ? 'internal' : 'public', durable_effects: 1, replays: 4 };
        });
      }
      for (const blocked of ['processing', 'manual_review', 'conflict']) {
        await t1RollbackCheck(`native_${blocked}_refuses_both_releases_and_transports`, async () => {
          const sample = fixture(blocked);
          const result = await t1RollbackNativeRpc('claim_stripe_webhook_event', {
            p_event_id: sample.id, p_event_type: sample.type, p_object_id: sample.data.object.id,
            p_payload_sha256: blocked === 'conflict' ? 'f'.repeat(64) : createHash('sha256').update(JSON.stringify(sample)).digest('hex'), p_claim_token: token,
          });
          assert.equal(result.data, 'claimed');
          if (blocked === 'manual_review') assert.equal((await t1RollbackNativeRpc('quarantine_stripe_webhook_event', {
            p_event_id: sample.id, p_claim_token: token, p_error_code: 'SYNTHETIC_MANUAL_REVIEW',
          })).data, true);
          for (const target of routes) {
            const response = await t1RollbackDispatch(target, sample);
            assert.deepEqual(response, { status: 500, body: { error: 'Erreur interne' } });
            assert.equal(rpcObservations.at(-1).result, blocked);
          }
          assert.equal(count(sample.id), 0);
          return { durable_effects: 0, state: state(sample.id).status };
        });
      }
      await t1RollbackCheck('native_uncertain_effect_quarantines_once_and_never_replays', async () => {
        const sample = fixture('uncertain_effect');
        const initial = await t1RollbackDispatch(routes[0], sample, { failAfterEffect: true });
        assert.equal(initial.status, 500);
        for (const target of routes) {
          assert.equal((await t1RollbackDispatch(target, sample)).status, 500);
          assert.equal(rpcObservations.at(-1).result, 'manual_review');
        }
        assert.equal(count(sample.id), 1); assert.equal(state(sample.id).status, 'manual_review');
        return { durable_effects: 1, quarantined: true };
      });
      await t1RollbackCheck('native_real_local_hmac_and_internal_auth_refuse_before_claim', async () => {
        const before = rows().length;
        for (const target of routes) {
          const headers = target.internal ? { 'x-internal-secret': 'wrong' } : { 'stripe-signature': 'forged' };
          assert.equal((await t1RollbackDispatch(target, fixture('invalid_auth'), { headers })).status, target.internal ? 401 : 400);
        }
        assert.equal(rows().length, before); assert.equal(state(fixture('invalid_auth').id), undefined);
      });
    } else {
      const before = rows();
      assert.equal(before.length, 13, 'RESTORE_MISSING_OR_EXTRA_FIXTURE_EFFECTS');
      await t1RollbackCheck('restored_completed_events_remain_duplicate_for_all_routes_and_releases', async () => {
        for (const [index, type] of types.entries()) {
          const sample = fixture(`completed_${index}`, type);
          for (const target of routes) assert.deepEqual(await t1RollbackDispatch(target, sample), {
            status: 200, body: { received: true, duplicate: true },
          });
          assert.equal(count(sample.id), 1);
        }
        return { completed_events: 12, replay_requests: 48, added_effects: 0 };
      });
      await t1RollbackCheck('restored_uncertain_and_conflicting_events_never_dispatch', async () => {
        for (const suffix of ['processing', 'manual_review', 'conflict', 'uncertain_effect']) {
          for (const target of routes) {
            assert.equal((await t1RollbackDispatch(target, fixture(suffix))).status, 500);
            const allowed = suffix === 'processing' ? ['processing', 'manual_review'] : [suffix === 'uncertain_effect' ? 'manual_review' : suffix];
            assert.ok(allowed.includes(rpcObservations.at(-1).result));
          }
          assert.equal(count(fixture(suffix).id), suffix === 'uncertain_effect' ? 1 : 0);
        }
        return { refusal_requests: 16, added_effects: 0, stale_processing_may_quarantine: true };
      });
      await t1RollbackCheck('restored_durable_effect_rows_unchanged_after_all_replays', async () => {
        assert.deepEqual(rows(), before);
        return { rows: before.length, duplicate_effects: 0 };
      });
    }
  }
} catch (error) { fatal = { error: error.message }; }
const report = {
  phase, status: fatal || checks.some(check => check.status === 'FAIL') ? 'FAIL' : 'PASS', releases, container, database,
  checks, fatal, sourceHashes, ssh_calls: sshCalls, rpcObservations, provider_network_calls: forbiddenProviderCalls,
  real_financial_orders: 0, real_payments: 0,
  limits: ['Pinned source VM with real HMAC and native PostgreSQL RPC', 'Business effects are synthetic durable rows',
    'No Next server or fallback Docker image qualification', 'Restore transport replay is separate from parent dump/crash/concurrency evidence'],
};
writeFileSync(path.join(here, `${phase}-results.json`), JSON.stringify(report, null, 2) + '\n');
process.stdout.write(JSON.stringify({ phase, status: report.status, checks: checks.length, ssh_calls: sshCalls, fatal }) + '\n');
if (report.status !== 'PASS') process.exitCode = 1;
