import test from 'node:test';
import assert from 'node:assert/strict';
import { createJsonReader, retryAfterMs } from './read-transport.ts';

test('202 Retry-After conserve acceptation inconnue et interdit une nouvelle lecture immédiate', async () => {
  let calls = 0;
  const read = createJsonReader(async () => { calls++; return new Response(null, { status: 202, headers: { 'Retry-After': '5' } }); });
  const result = await read('https://pending.test');
  assert.equal(result.state, 'unknown'); assert.equal(result.retry_after_ms, 5000);
  assert.deepEqual(result.phases, ['sent', 'accepted', 'unknown']);
  assert.equal((await read('https://pending.test')).reason, 'provider_cooldown'); assert.equal(calls, 1);
});
test('un refus concurrent interrompt aussi les retries 5xx déjà en attente', async () => {
  let calls = 0;
  const read = createJsonReader(async url => { calls++; return new Response(null, {
    status: String(url).endsWith('/denied') ? 429 : 503,
    headers: String(url).endsWith('/denied') ? { 'Retry-After': '60' } : {},
  }); });
  const retrying = read('https://race.test/retrying');
  await new Promise(resolve => setTimeout(resolve, 10));
  await read('https://race.test/denied');
  assert.equal((await retrying).reason, 'provider_cooldown'); assert.equal(calls, 2);
});
test('des délais concurrents ne raccourcissent pas le refus déjà reçu', async () => {
  const read = createJsonReader(async url => new Response(null, { status: 429,
    headers: { 'Retry-After': String(url).endsWith('/long') ? '60' : '1' } }));
  await Promise.all([read('https://delay.test/long'), read('https://delay.test/short')]);
  assert.ok((await read('https://delay.test/next')).retry_after_ms! > 50_000);
});
test('la limite des origines ne laisse pas perdre un nouveau cooldown', async () => {
  let calls = 0;
  const read = createJsonReader(async () => { calls++; return new Response(null, { status: 429, headers: { 'Retry-After': '60' } }); }, 1);
  await read('https://first.test'); await read('https://second.test');
  const last = await read('https://second.test');
  assert.equal(last.attempts, 0); assert.equal(calls, 2);
});
test('les options envoyées sont figées au moment de la lecture', async () => {
  let header: string | null = null;
  const read = createJsonReader(async (_url, init) => { header = new Headers(init?.headers).get('x-scope'); return Response.json({}); });
  const headers = { 'x-scope': 'synthetic-first' };
  const work = read('https://scope.test', { headers });
  headers['x-scope'] = 'synthetic-second'; await work;
  assert.equal(header, 'synthetic-first');
});
test('Retry-After négatif ou date non HTTP ne devient pas un délai écoulé valide', () => {
  for (const value of ['-1', '1e2', '0x10', '2026-10-12', '1/2/2026']) assert.equal(retryAfterMs(value), undefined);
});
