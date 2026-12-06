import test from 'node:test';
import assert from 'node:assert/strict';
import { createJsonReader, retryAfterMs } from './read-transport.ts';
const URL = 'https://example.test/market';
const tick = () => new Promise(resolve => setImmediate(resolve));

test('100 lecteurs partagent un GET, annulation individuelle et résultats isolés', async () => {
  let calls = 0;
  let release!: (r: Response) => void;
  let upstream!: AbortSignal;
  const read = createJsonReader(async (_url, init) => { calls++; upstream = init!.signal!; return new Promise(resolve => { release = resolve; }); });
  const controller = new AbortController();
  const cancelled = read(URL, { signal: controller.signal });
  const requests = Array.from({ length: 100 }, () => read(URL));
  await tick(); controller.abort();
  const cancellation = await cancelled;
  assert.equal(cancellation.state, 'cancelled'); assert.equal(cancellation.attempts, 1);
  assert.deepEqual(cancellation.phases, ['sent', 'cancelled']);
  assert.equal(upstream.aborted, false);
  release(Response.json({ value: 1 }));
  const results = await Promise.all(requests);
  assert.equal(calls, 1);
  assert.deepEqual(results[0].phases, ['sent', 'accepted', 'confirmed']);
  (results[0].body as { value: number }).value = 99;
  assert.deepEqual(results[1].body, { value: 1 });
});

test('dernier abandon arrête amont; sa réponse tardive ne remplace pas la nouvelle lecture', async () => {
  const releases: Array<(r: Response) => void> = [];
  const signals: AbortSignal[] = [];
  const read = createJsonReader(async (_url, init) => { signals.push(init!.signal!); return new Promise(resolve => releases.push(resolve)); });
  const controller = new AbortController();
  const old = read(URL, { signal: controller.signal });
  await tick(); controller.abort();
  assert.equal((await old).state, 'cancelled');
  assert.equal(signals[0].aborted, true);
  const fresh = read(URL);
  await tick(); releases[0](Response.json('old')); releases[1](Response.json('fresh'));
  assert.equal((await fresh).body, 'fresh');
});

for (const status of [401, 403, 418, 429, 451]) {
  test(`HTTP ${status} terminal, sans relais ni retry immédiat`, async () => {
    let calls = 0;
    const read = createJsonReader(async () => { calls++; return Response.json({}, { status, headers: { 'Retry-After': '10' } }); });
    const result = await read(URL);
    assert.equal(result.state, 'failed'); assert.equal(result.status, status); assert.equal(calls, 1);
    assert.equal(result.retry_after_ms, 10_000);
    assert.equal((await read(URL)).reason, 'provider_cooldown'); assert.equal(calls, 1);
  });
}
test('Retry-After secondes/date, délai écoulé et malformed', () => {
  assert.equal(retryAfterMs('1.2'), 1200);
  assert.equal(retryAfterMs('Mon, 12 Oct 2026 10:00:01 GMT', Date.parse('2026-10-12T10:00:00Z')), 1000);
  assert.equal(retryAfterMs('Mon, 12 Oct 2026 10:00:01 GMT', Date.parse('2026-10-12T11:00:00Z')), 0);
  assert.equal(retryAfterMs('garbage'), undefined);
});
test('5xx retry borné, récupération confirmée et limite ferme', async () => {
  let calls = 0;
  const read = createJsonReader(async () => ++calls === 1 ? new Response(null, { status: 503 }) : Response.json('recovered'));
  assert.equal((await read(URL)).body, 'recovered'); assert.equal(calls, 2);
  const failed = createJsonReader(async () => new Response(null, { status: 500 }));
  const result = await failed(URL, { maxAttempts: 2 });
  assert.equal(result.state, 'failed'); assert.equal(result.attempts, 2);
});
test('timeout avant headers et pendant JSON reste inconnu; 202 ne confirme pas de résultat', async () => {
  for (const fetcher of [async () => new Promise<Response>(() => {}), async () => ({ status: 200, json: () => new Promise(() => {}) } as Response)]) {
    const result = await createJsonReader(fetcher)(URL, { timeoutMs: 5 });
    assert.equal(result.state, 'unknown'); assert.equal(result.reason, 'timeout'); assert.equal(result.attempts, 1);
  }
  const pending = await createJsonReader(async () => new Response(null, { status: 202 }))(URL);
  assert.equal(pending.state, 'unknown'); assert.deepEqual(pending.phases, ['sent', 'accepted', 'unknown']);
});
test('JSON malformé, réseau inconnu, capacité et signal déjà annulé', async () => {
  assert.equal((await createJsonReader(async () => new Response('{'))(URL)).reason, 'malformed_json');
  assert.equal((await createJsonReader(async () => { throw new Error('synthetic credential must not leak'); })(URL)).reason, 'network_error');
  const controller = new AbortController(); controller.abort();
  assert.equal((await createJsonReader(async () => { throw new Error('must not send'); })(URL, { signal: controller.signal })).attempts, 0);
  const read = createJsonReader(async () => new Promise(() => {}), 1);
  const first = read(URL, { timeoutMs: 10 });
  assert.equal((await read(URL + '/second')).reason, 'capacity'); await first;
});
test('budgets invalides rejetés avant réseau et auth distincte jamais coalescée', async () => {
  let calls = 0;
  const read = createJsonReader(async () => { calls++; return Response.json({}); });
  await assert.rejects(read(URL, { maxAttempts: 4 }));
  await assert.rejects(read('http://example.test'));
  await Promise.all([read(URL, { headers: { token: 'synthetic-a' } }), read(URL, { headers: { token: 'synthetic-b' } })]);
  assert.equal(calls, 2);
});
