import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { deliverWatchdogAlert, shouldDeliverWatchdogAlert } from './watchdog-alerts.mjs';

const event = { component: 'midas-watchdog', state: 'degraded', consecutiveFailures: 1,
  results: [{ path: '/api/status', ok: false, status: 503, latencyMs: 12 }], observedAt: '2026-10-15T00:00:00.000Z' };

test('watchdog retries failed delivery, limits delivered reminders to hourly and emits recovery', () => {
  assert.equal(shouldDeliverWatchdogAlert('healthy', 'initial'), false);
  assert.equal(shouldDeliverWatchdogAlert('degraded', 'healthy'), true);
  assert.equal(shouldDeliverWatchdogAlert('degraded', 'degraded'), true);
  assert.equal(shouldDeliverWatchdogAlert('healthy', 'degraded'), true);
  assert.equal(shouldDeliverWatchdogAlert('healthy', 'healthy'), false);
  assert.equal(shouldDeliverWatchdogAlert('degraded', 'degraded', 300000, 0), false);
  assert.equal(shouldDeliverWatchdogAlert('degraded', 'degraded', 3599999, 0), false);
  assert.equal(shouldDeliverWatchdogAlert('degraded', 'degraded', 3600000, 0), true);
  assert.equal(shouldDeliverWatchdogAlert('degraded', 'degraded', 300000, null), true);
  assert.equal(shouldDeliverWatchdogAlert('degraded', 'healthy', 300000, 299000), true);
  assert.equal(shouldDeliverWatchdogAlert('degraded', 'degraded', -1, 0), false);
});

test('watchdog alert is optional and fail-closed on partial or unsafe configuration', async () => {
  assert.equal(await deliverWatchdogAlert(event), 'not_configured');
  assert.equal(await deliverWatchdogAlert(event, { destination: 'https://alerts.invalid' }), 'misconfigured');
  assert.equal(await deliverWatchdogAlert(event, { destination: 'http://remote.invalid', token: 'synthetic-token' }), 'misconfigured');
});

test('watchdog alert sends only the bounded operational receipt with bearer authentication', async () => {
  let captured;
  const result = await deliverWatchdogAlert(event, {
    destination: 'https://alerts.invalid/midas', token: 'synthetic-token',
    fetchImpl: async (url, init) => { captured = { url, init }; return new Response(null, { status: 204 }); },
  });
  assert.equal(result, 'delivered');
  assert.equal(captured.url, 'https://alerts.invalid/midas');
  assert.equal(captured.init.headers.authorization, 'Bearer synthetic-token');
  assert.deepEqual(JSON.parse(captured.init.body), event);
  assert.doesNotMatch(captured.init.body, /synthetic-token|alerts\.invalid/);
});

test('watchdog alert reports provider refusal without exposing its response', async () => {
  const result = await deliverWatchdogAlert(event, {
    destination: 'http://127.0.0.1:9999/alert', token: 'synthetic-token',
    fetchImpl: async () => new Response('private provider diagnostic', { status: 500 }),
  });
  assert.equal(result, 'failed');
});

test('watchdog can reuse a Sentry-compatible PURAMA collector without an added service', async () => {
  let captured;
  const result = await deliverWatchdogAlert(event, {
    sentryDsn: 'https://public-project-key@errors.example.test/42',
    fetchImpl: async (url, init) => { captured = { url, init }; return Response.json({ id: JSON.parse(init.body).event_id }); },
  });
  assert.equal(result, 'delivered');
  assert.equal(captured.url, 'https://errors.example.test/api/42/store/');
  assert.match(captured.init.headers['x-sentry-auth'], /sentry_key=public-project-key/);
  const body = JSON.parse(captured.init.body);
  assert.equal(body.message, 'MIDAS watchdog degraded');
  assert.deepEqual(body.extra.results, event.results);
  assert.doesNotMatch(captured.init.body, /errors\.example\.test|public-project-key/);
});

test('watchdog refuses ambiguous or unsafe Sentry-compatible alert configuration', async () => {
  assert.equal(await deliverWatchdogAlert(event, { sentryDsn: 'http://errors.example.test/42' }), 'misconfigured');
  assert.equal(await deliverWatchdogAlert(event, { sentryDsn: 'https://errors.example.test/not-a-project' }), 'misconfigured');
  assert.equal(await deliverWatchdogAlert(event, { sentryDsn: 'https://key@errors.example.test/42',
    destination: 'https://alerts.example.test', token: 'synthetic-token' }), 'misconfigured');
});


test('watchdog requires the exact collector receipt instead of trusting a successful HTTP status', async () => {
  for (const body of ['<html>login</html>', '{}', JSON.stringify({ id: 'another-event' })]) {
    assert.equal(await deliverWatchdogAlert(event, {
      sentryDsn: 'https://synthetic@errors.example.test/42',
      fetchImpl: async () => new Response(body, { status: 200 }),
    }), 'failed');
  }
});


test('watchdog bounds collector receipt size and interrupted response bodies', async () => {
  assert.equal(await deliverWatchdogAlert(event, {
    sentryDsn: 'https://synthetic@errors.example.test/42',
    fetchImpl: async () => new Response('x'.repeat(4097), { status: 200 }),
  }), 'failed');
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.write('{"id":"');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const endpoint = `http://127.0.0.1:${server.address().port}/store`;
    assert.equal(await deliverWatchdogAlert(event, {
      sentryDsn: 'https://synthetic@errors.example.test/42', timeoutMs: 1000,
      fetchImpl: (_url, init) => fetch(endpoint, init),
    }), 'failed');
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});


test('watchdog accepts the production GlitchTip event_id receipt and rejects conflicting ids', async () => {
  for (const variant of ['event_id', 'both', 'conflict']) {
    const result = await deliverWatchdogAlert(event, {
      sentryDsn: 'https://synthetic@errors.example.test/42',
      fetchImpl: async (_url, init) => {
        const eventId = JSON.parse(init.body).event_id;
        return Response.json(variant === 'event_id' ? { event_id: eventId } :
          { event_id: eventId, id: variant === 'both' ? eventId : 'another-event' });
      },
    });
    assert.equal(result, variant === 'conflict' ? 'failed' : 'delivered');
  }
});
