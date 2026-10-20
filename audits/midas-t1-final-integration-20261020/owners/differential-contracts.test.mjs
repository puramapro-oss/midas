import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const owner = 'b2e623e3c1591b8d12a82a793ef91e1c2d35bbac';
const previous = '2f604d31cf6039a602da022ebc089adb30e04082';
const root = new URL('../../../', import.meta.url);
const requireInstalled = createRequire(new URL('../../../package.json', import.meta.url));
const fingerprints = new Map();
const evidence = [];
const requestId = '0fca7502-bb33-4a30-a29f-c75148dbad1b';

function readSource(ref, file) {
  const source = execFileSync('git', ['show', `${ref}:${file}`], { cwd: root, encoding: 'utf8' });
  fingerprints.set(`${ref}:${file}`, createHash('sha256').update(source).digest('hex'));
  return source;
}

function loader(ref, runtime, mode) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const source = readSource(ref, file);
    const code = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    const query = {
      update: () => query,
      select: () => query,
      eq: () => query,
      single: async () => ({ data: { id: runtime.userId, stripe_customer_id: `customer-${runtime.userId}` } }),
      then: (resolve) => resolve(runtime.mutationResult),
    };
    const db = {
      from: () => query,
      rpc: async (name) => {
        runtime.rpcCalls.push(name);
        return { data: name === 'claim_stripe_webhook_event' ? runtime.claim : true, error: null };
      },
    };
    const provider = {
      subscriptions: { retrieve: async () => ({ metadata: { user_id: 'user-a' } }) },
      webhooks: { constructEvent: () => runtime.event },
    };
    const handlerNames = [
      'handleCheckoutCompleted', 'handleInvoicePaid', 'handleInvoicePaymentFailed', 'handleChargeRefunded',
      'handleSubscriptionEvent', 'handleAccountUpdated', 'handleTransferCreated', 'handleTransferReversed', 'handlePayoutEvent',
    ];
    const handlers = Object.fromEntries(handlerNames.map((name) => [name, async () => { runtime.businessCalls += 1; }]));
    function dependency(specifier) {
      if (specifier === 'node:crypto' || specifier === 'zod') return requireInstalled(specifier);
      if (specifier === 'next/server') return { NextResponse: { json: (body, options) => Response.json(body, options) } };
      if (specifier === 'next/headers') return { cookies: async () => ({ getAll: () => [], get: () => undefined }) };
      if (specifier === '@/lib/supabase/request-client') return {
        createReadOnlyServerClient: () => ({ ...db, auth: { getUser: async () => ({ data: { user: { id: runtime.userId } } }) } }),
      };
      if (specifier === '@/lib/stripe/helpers') return { getStripe: () => provider, getAdminSupabase: () => db };
      if (specifier === '@/lib/stripe/plans') return { PLANS: { pro: { priceId: { monthly: 'price_fixture' } } } };
      if (specifier === '@/lib/commission-engine' || specifier === '@/lib/karma/dispatch' || specifier === '@/lib/constants/prime') return {};
      if (specifier === './handlers-subscription') return handlers;
      if (mode === 'webhook' && (specifier === './handlers-payment' || specifier === './handlers-connect')) return handlers;
      if (specifier === 'stripe') return class StripeFixture {
        customers = { create: async () => { throw new Error('UNEXPECTED_CUSTOMER_CREATION'); } };
        checkout = { sessions: { create: async (params, options) => {
          const serialized = JSON.stringify(params);
          const prior = runtime.sessions.get(options.idempotencyKey);
          runtime.checkoutCalls.push({ user: runtime.userId, key: options.idempotencyKey });
          if (prior && prior.payload !== serialized) throw new Error('SIMULATED_IDEMPOTENCY_PARAMETER_MISMATCH');
          if (!prior) runtime.sessions.set(options.idempotencyKey, {
            payload: serialized, url: `https://fixture.invalid/session-${runtime.sessions.size + 1}`,
          });
          return { url: runtime.sessions.get(options.idempotencyKey).url };
        } } };
      };
      const target = specifier.startsWith('@/') ? `src/${specifier.slice(2)}`
        : specifier.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)) : null;
      if (!target) throw new Error(`UNEXPECTED_IMPORT:${specifier}`);
      return load(target.endsWith('.ts') ? target : `${target}.ts`);
    }
    vm.runInNewContext(code, {
      exports, require: dependency, Response,
      process: { env: { STRIPE_WEBHOOK_SECRET: 'synthetic-fixture-marker', NEXT_PUBLIC_SITE_URL: 'https://midas-fixture.invalid' } },
    }, { timeout: 1000 });
    return exports;
  }
  return load;
}

function runtime() {
  return { userId: 'user-a', mutationResult: { data: null, error: null }, claim: 'claimed', rpcCalls: [],
    checkoutCalls: [], sessions: new Map(), businessCalls: 0,
    event: { id: 'evt_fixture', type: 'invoice.payment_failed', data: { object: { id: 'invoice_fixture',
      subscription: 'subscription_fixture', metadata: { app: 'midas' } } } } };
}

for (const [label, mutationResult] of [
  ['resolved_42501', { data: null, error: { code: '42501' } }], ['missing_result', undefined],
]) {
  test(`current owner quarantines ${label} rather than completing the event`, async () => {
    const r = runtime(); r.mutationResult = mutationResult;
    const load = loader(owner, r, 'payment');
    const payment = load('src/app/api/stripe/webhook/handlers-payment.ts');
    const ledger = load('src/lib/stripe/webhook-ledger.ts');
    const db = { rpc: async (name) => { r.rpcCalls.push(name); return { data: name === 'claim_stripe_webhook_event' ? 'claimed' : true, error: null }; },
      from: () => { const q = { update: () => q, eq: () => q, then: (resolve) => resolve(mutationResult) }; return q; } };
    await assert.rejects(ledger.withStripeWebhookClaim(r.event, '{}', db, () => payment.handleInvoicePaymentFailed(
      r.event.data.object, { subscriptions: { retrieve: async () => ({ metadata: { user_id: 'user-a' } }) } }, db,
    )), /STRIPE_PERSISTENCE_FAILED/);
    assert.deepEqual(r.rpcCalls, ['claim_stripe_webhook_event', 'quarantine_stripe_webhook_event']);
    evidence.push({ case: label, outcome: 'PASS_CORRECTED', rpcCalls: r.rpcCalls });
  });
}

function checkoutRequest() {
  return new Request('https://midas-fixture.invalid/api/stripe/checkout', { method: 'POST',
    body: JSON.stringify({ plan: 'pro', period: 'monthly', idempotencyKey: requestId }) });
}

test('current Checkout and previous binary preserve the same provider key and response', async () => {
  const r = runtime();
  const current = loader(owner, r, 'checkout')('src/app/api/stripe/checkout/route.ts');
  const old = loader(previous, r, 'checkout')('src/app/api/stripe/checkout/route.ts');
  const a = await current.POST(checkoutRequest());
  const b = await old.POST(checkoutRequest());
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  const nextBody = await a.json(); const previousBody = await b.json();
  assert.deepEqual(nextBody, previousBody);
  assert.equal(r.checkoutCalls[0].key, requestId); assert.equal(r.checkoutCalls[1].key, requestId);
  assert.equal(r.sessions.size, 1);
  evidence.push({ case: 'checkout_rollback', outcome: 'PASS_CORRECTED', calls: r.checkoutCalls,
    current_response: nextBody, previous_response: previousBody, simulated_sessions: r.sessions.size });
});

test('another user cannot receive the first user session under the simulated Stripe parameter conflict contract', async () => {
  const r = runtime();
  const route = loader(owner, r, 'checkout')('src/app/api/stripe/checkout/route.ts');
  const first = await route.POST(checkoutRequest());
  assert.equal(first.status, 200);
  r.userId = 'user-b';
  const other = await route.POST(checkoutRequest());
  assert.equal(other.status, 500);
  const response = await other.json();
  assert.deepEqual(response, { error: 'Erreur interne' });
  evidence.push({ case: 'same_uuid_other_user', outcome: 'PASS_SIMULATED_PROVIDER_CONTRACT', response,
    assumption: 'Stripe rejects same idempotency key when server-authored payload parameters differ; no live provider verification' });
});

test('ledger rollback remains unsafe: previous route dispatches an event recorded completed by the new ledger', async () => {
  const r = runtime(); r.claim = 'completed';
  const current = loader(owner, r, 'webhook')('src/app/api/stripe/webhook/route.ts');
  const old = loader(previous, r, 'webhook')('src/app/api/stripe/webhook/route.ts');
  const makeRequest = () => new Request('https://midas-fixture.invalid/api/stripe/webhook', {
    method: 'POST', headers: { 'stripe-signature': 'synthetic-fixture-signature' }, body: JSON.stringify(r.event),
  });
  const a = await current.POST(makeRequest());
  assert.equal(a.status, 200); assert.equal(r.businessCalls, 0);
  const beforeRollback = await a.json();
  const b = await old.POST(makeRequest());
  assert.equal(b.status, 200); assert.equal(r.businessCalls, 1);
  evidence.push({ case: 'webhook_ledger_rollback', outcome: 'FAIL_REPRODUCED_IN_ISOLATION',
    current_response: beforeRollback, previous_response: await b.json(), current_handler_calls: 0,
    previous_handler_calls: r.businessCalls, rpcCalls: r.rpcCalls,
    caveat: 'Signature verification and financial handler mocked; proves dispatcher invocation, not actual duplicate payment' });
});

after(() => writeFileSync(new URL('./differential-results.json', import.meta.url), JSON.stringify({
  owner, previous, cases: evidence, fingerprints: Object.fromEntries(fingerprints),
  external_network_calls: 0, database_calls: 0, financial_orders: 0,
}, null, 2) + '\n'));
