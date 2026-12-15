import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { probeWatchdogEndpoint, validateWatchdogEvidence } from './watchdog-probe.mjs';

const now = Date.parse('2026-10-20T18:00:00.000Z');
const status = { app: 'midas', status: 'ok', services: { public_market_data: 'operational' },
  timestamp: new Date(now).toISOString() };
const readiness = { success: true, mode: 'read_only', liveTradingEnabled: false,
  providers: { kraken: {
    status: 'up', evidence: 'authenticated_read_only_request', target: 'production',
    checks: ['api_key_info', 'account', 'open_orders', 'closed_orders'],
    permissions: { trading: 'enabled', funding: 'disabled', withdrawals: 'disabled' },
  }, metaapi: {
    status: 'disabled', evidence: 'none', latencyMs: 0, checks: [], reason: 'provider_disabled',
  } } };
const reconciliation = { success: true, anomalies_found: 0, anomalies: [], timestamp: status.timestamp };
const live = { mode: 'observation_only', enabled: false, busy: false, unknown: 0, processed: 0, deferred: 0 };
const examples = [
  ['/api/status', status],
  ['/api/cron/broker-readiness', readiness],
  ['/api/cron/reconciliation', reconciliation],
  ['/api/cron/live-reconciliation', live],
];
const options = { baseUrl: 'https://synthetic.invalid', timeoutMs: 1000, now: () => now };

for (const [path, body] of examples) {
  test(`accepts only the expected operational receipt for ${path}`, async () => {
    let request;
    const result = await probeWatchdogEndpoint(path, { ...options, cronSecret: 'synthetic-only',
      fetchImpl: async (_url, init) => { request = init; return Response.json(body); } });
    assert.equal(result.ok, true);
    assert.equal(result.reason, 'verified_observation');
    assert.equal(request.method, 'GET');
    assert.equal(request.redirect, 'error');
    assert.equal(request.cache, 'no-store');
    assert.equal(request.headers.authorization, 'Bearer synthetic-only');
    assert.doesNotMatch(JSON.stringify(result), /synthetic-only|providers|anomalies/);
  });
}

test('HTTP 200 with failed market data or reconciliation anomalies is degraded', async () => {
  for (const [path, body] of [
    ['/api/status', { ...status, status: 'degraded' }],
    ['/api/status', { ...status, services: { public_market_data: 'degraded' } }],
    ['/api/status', { ...status, services: { kraken_public_market_data: 'operational' } }],
    ['/api/cron/reconciliation', { ...reconciliation, anomalies_found: 1, anomalies: [{ secret: 'never-log' }] }],
    ['/api/cron/reconciliation', { ...reconciliation, anomalies: [{ secret: 'never-log' }] }],
  ]) {
    const result = await probeWatchdogEndpoint(path, { ...options, fetchImpl: async () => Response.json(body) });
    assert.equal(result.ok, false);
    assert.equal(result.status, 200);
    assert.doesNotMatch(JSON.stringify(result), /never-log|secret/);
  }
});

test('timestamps missing, malformed, future or beyond TTL cannot become healthy', () => {
  for (const timestamp of [undefined, null, 'tomorrow', new Date(now + 1).toISOString(),
    new Date(now - 120001).toISOString()]) {
    assert.equal(validateWatchdogEvidence('/api/status', { ...status, timestamp }, now), false);
    assert.equal(validateWatchdogEvidence('/api/cron/reconciliation', { ...reconciliation, timestamp }, now), false);
  }
  assert.equal(validateWatchdogEvidence('/api/status', { ...status, timestamp: new Date(now - 120000).toISOString() }, now), true);
});

test('incomplete, wrong-mode or unconfigured broker evidence fails closed', () => {
  for (const body of [{}, { ...readiness, success: false }, { ...readiness, mode: 'live' },
    { ...readiness, liveTradingEnabled: true }, { ...readiness, providers: { kraken: { status: 'up' } } },
    { ...readiness, providers: { ...readiness.providers, kraken: { status: 'not_configured' } } }]) {
    assert.equal(validateWatchdogEvidence('/api/cron/broker-readiness', body, now), false);
  }
});

test('Kraken health requires authenticated evidence and safe funding and withdrawal permissions', () => {
  const { kraken, metaapi } = readiness.providers;
  for (const delta of [
    { evidence: 'none' }, { target: 'demo' }, { checks: undefined }, { permissions: undefined },
    ...kraken.checks.map(missing => ({ checks: kraken.checks.filter(check => check !== missing) })),
    { permissions: { ...kraken.permissions, funding: 'enabled' } },
    { permissions: { ...kraken.permissions, withdrawals: 'unknown' } },
  ]) {
    const body = { ...readiness, providers: { kraken: { ...kraken, ...delta }, metaapi } };
    assert.equal(validateWatchdogEvidence('/api/cron/broker-readiness', body, now), false);
  }
});

test('a retired MetaApi provider cannot be replaced by an active, failed or missing probe', () => {
  for (const metaapi of [undefined, null, { status: 'up' }, { status: 'down' },
    { status: 'not_configured' }, { status: 'disabled' },
    { ...readiness.providers.metaapi, evidence: 'authenticated_read_only_get' },
    { ...readiness.providers.metaapi, reason: 'provider_rejected' },
    { ...readiness.providers.metaapi, checks: ['account_server'] },
    { ...readiness.providers.metaapi, checks: undefined },
    { ...readiness.providers.metaapi, latencyMs: 1 }]) {
    assert.equal(validateWatchdogEvidence('/api/cron/broker-readiness', {
      ...readiness, providers: { ...readiness.providers, metaapi },
    }, now), false);
  }
});

test('explicit MetaApi retirement never makes unavailable Kraken or live trading healthy', async () => {
  for (const delta of [
    { providers: { ...readiness.providers, kraken: { status: 'down' } } },
    { providers: { ...readiness.providers, kraken: { status: 'disabled' } } },
    { providers: { metaapi: readiness.providers.metaapi } },
    { success: false }, { liveTradingEnabled: true }, { mode: 'live' },
  ]) {
    const result = await probeWatchdogEndpoint('/api/cron/broker-readiness', {
      ...options, fetchImpl: async () => Response.json({ ...readiness, ...delta }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'invalid_or_degraded_evidence');
  }
});

test('live observation tolerates the disabled engine but not unknown intents, backlog or unexpected activation', () => {
  for (const delta of [{ enabled: true }, { busy: true }, { unknown: 1 }, { deferred: 1 },
    { processed: -1 }, { processed: 0.5 }, { unknown: '0' }, { error: 'private-detail' }]) {
    assert.equal(validateWatchdogEvidence('/api/cron/live-reconciliation', { ...live, ...delta }, now), false);
  }
  assert.equal(validateWatchdogEvidence('/api/cron/live-reconciliation', live, now), true);
});

test('unrecognized paths never cause a request', async () => {
  const result = await probeWatchdogEndpoint('/api/trade', { ...options, fetchImpl: () => assert.fail('unexpected request') });
  assert.equal(result.ok, false);
  assert.equal(result.status, 0);
});

test('missing bodies, HTML, malformed JSON and oversized receipts fail without exposing contents', async () => {
  for (const response of [
    new Response('<html>private-detail</html>', { status: 200 }),
    new Response('{"private-detail":', { headers: { 'content-type': 'application/json' } }),
    new Response(null, { status: 204 }),
    Response.json({ ...status, privateDetail: 'x'.repeat(65537) }),
    new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '99999999' } }),
  ]) {
    const result = await probeWatchdogEndpoint('/api/status', { ...options, fetchImpl: async () => response });
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /private-detail|privateDetail|xxxxx/);
  }
});

test('provider errors and thrown secrets never reach the operational receipt', async () => {
  for (const fetchImpl of [async () => new Response('private-detail', { status: 403 }),
    async () => { throw new Error('private-detail'); }]) {
    const result = await probeWatchdogEndpoint('/api/status', { ...options, fetchImpl });
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /private-detail/);
  }
});

test('the timeout bounds an interrupted body, not just response headers', async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{"app":"midas",');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const result = await probeWatchdogEndpoint('/api/status', {
      ...options, baseUrl: `http://127.0.0.1:${server.address().port}`,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'timeout');
    assert.ok(result.latencyMs < 5000);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
