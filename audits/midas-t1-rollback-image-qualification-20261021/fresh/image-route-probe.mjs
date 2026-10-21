import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import pg from 'pg';

const phase = process.env.T1_PHASE;
const transport = process.env.T1_TRANSPORT;
const release = process.env.T1_RELEASE;
assert.ok(['seed', 'replay'].includes(phase), 'T1_PHASE');
assert.ok(['public', 'internal'].includes(transport), 'T1_TRANSPORT');
assert.ok(['candidate', 'fallback'].includes(release), 'T1_RELEASE');

const pool = new pg.Pool({
  host: process.env.T1_PG_HOST,
  port: 5432,
  user: 'postgres',
  database: process.env.T1_DATABASE,
  max: 2,
});
const stripeSecret = 'sk_test_SYNTHETIC_T1_IMAGE_ONLY';
const webhookSecret = 'whsec_SYNTHETIC_T1_IMAGE_ONLY';
const internalSecret = 'SYNTHETIC_T1_INTERNAL_ONLY';
const observations = [];

function t1FreshImageRpcBridge(name, args) {
  const specs = {
    claim_stripe_webhook_event: {
      keys: ['p_event_id', 'p_event_type', 'p_object_id', 'p_payload_sha256', 'p_claim_token'],
      sql: 'select midas.claim_stripe_webhook_event($1,$2,$3,$4,$5) as result',
    },
    complete_stripe_webhook_event: {
      keys: ['p_event_id', 'p_claim_token'],
      sql: 'select midas.complete_stripe_webhook_event($1,$2) as result',
    },
    quarantine_stripe_webhook_event: {
      keys: ['p_event_id', 'p_claim_token', 'p_error_code'],
      sql: 'select midas.quarantine_stripe_webhook_event($1,$2,$3) as result',
    },
  };
  const spec = specs[name];
  assert.ok(spec, `RPC_NOT_ALLOWLISTED:${name}`);
  return pool.query(spec.sql, spec.keys.map(key => args[key])).then(async result => {
    const value = result.rows[0].result;
    observations.push({ name, event_id: args.p_event_id, result: value });
    if (name === 'complete_stripe_webhook_event' && value === true) {
      await pool.query(
        'insert into midas.t1_image_effects(event_id,first_release,first_transport) values ($1,$2,$3) on conflict (event_id) do nothing',
        [args.p_event_id, release, transport],
      );
    }
    return value;
  });
}

const server = http.createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const args = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const match = new URL(request.url, 'http://127.0.0.1').pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/);
    assert.ok(match, 'ONLY_RPC_ALLOWED');
    const value = await t1FreshImageRpcBridge(match[1], args);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(value));
  } catch (error) {
    response.writeHead(500, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ code: 'T1_SYNTHETIC_RPC_ERROR', message: error.message }));
  }
});
await new Promise(resolve => server.listen(17893, '127.0.0.1', resolve));

process.env.STRIPE_SECRET_KEY = stripeSecret;
process.env.STRIPE_WEBHOOK_SECRET = webhookSecret;
process.env.INTERNAL_WEBHOOK_SECRET = internalSecret;
process.env.SUPABASE_URL = 'http://127.0.0.1:17893';
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'SYNTHETIC_T1_SERVICE_ROLE_ONLY';

const routePath = transport === 'public'
  ? '/app/source/.next/server/app/api/stripe/webhook/route.js'
  : '/app/source/.next/server/app/api/internal/stripe-fulfillment/route.js';
const require = createRequire(import.meta.url);
const route = require(routePath).routeModule.userland;
const before = await pool.query("select count(*)::int as ledger from midas.stripe_webhook_events where event_id like 'evt_t1_image_%'");
const effectsBefore = await pool.query("select count(*)::int as effects from midas.t1_image_effects where event_id like 'evt_t1_image_%'");
const responses = [];
for (let index = 0; index < 16; index++) {
  const event = {
    id: `evt_t1_image_${String(index).padStart(2, '0')}`,
    object: 'event',
    api_version: '2025-09-30.clover',
    created: 1,
    livemode: false,
    pending_webhooks: 0,
    request: null,
    type: 'checkout.session.completed',
    data: { object: { id: `cs_test_t1_image_${index}`, object: 'checkout.session', metadata: { app: 'midas' } } },
  };
  const body = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac('sha256', webhookSecret).update(`${timestamp}.${body}`).digest('hex');
  const signature = `t=${timestamp},v1=${digest}`;
  const headers = transport === 'public'
    ? { 'stripe-signature': signature }
    : { 'x-internal-secret': internalSecret, 'x-stripe-signature': signature };
  const response = await route.POST(new Request('http://synthetic.invalid/t1', { method: 'POST', body, headers }));
  const payload = await response.json();
  responses.push({ event_id: event.id, status: response.status, duplicate: payload.duplicate === true });
  assert.equal(response.status, 200);
  assert.equal(payload.received, true);
  assert.equal(payload.duplicate === true, phase === 'replay');
}
const after = await pool.query("select count(*)::int as ledger from midas.stripe_webhook_events where event_id like 'evt_t1_image_%'");
const effectsAfter = await pool.query("select count(*)::int as effects from midas.t1_image_effects where event_id like 'evt_t1_image_%'");
const duplicateEffects = await pool.query("select count(*)::int as duplicates from (select event_id from midas.t1_image_effects group by event_id having count(*) > 1) d");
assert.equal(after.rows[0].ledger, 16);
assert.equal(effectsAfter.rows[0].effects, 16);
assert.equal(duplicateEffects.rows[0].duplicates, 0);
const routeBytes = await import('node:fs').then(({ readFileSync }) => readFileSync(routePath));
const report = {
  status: 'PASS', phase, transport, release,
  image_id: process.env.T1_IMAGE_ID,
  route_path: routePath,
  route_sha256: createHash('sha256').update(routeBytes).digest('hex'),
  requests: responses.length,
  duplicate_responses: responses.filter(item => item.duplicate).length,
  ledger_before: before.rows[0].ledger,
  ledger_after: after.rows[0].ledger,
  effects_before: effectsBefore.rows[0].effects,
  effects_after: effectsAfter.rows[0].effects,
  duplicate_effects: duplicateEffects.rows[0].duplicates,
  rpc_observations: observations,
  provider_network_calls: 0,
  real_payments_or_orders: 0,
};
console.log(JSON.stringify(report));
await new Promise(resolve => server.close(resolve));
await pool.end();
