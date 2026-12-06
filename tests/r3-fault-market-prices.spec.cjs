// R3 regression against the integrated T5 contract. Old textual assertions
// required inline fetch/502/500 and a 15s timeout. Real transport now owns IO:
// timeout504, cancel499, throttling429, other unavailability503. Actual route,
// price validator and reader below; only fetch and test budget substituted.
const test = require('node:test');
const assert = require('node:assert/strict');
async function harness(fetcher) {
  const { sourceLoader, TestResponse } = await import('../audits/midas-t4-20261012/source-loader.mjs');
  const { createJsonReader } = sourceLoader()('src/lib/data/read-transport.ts');
  const read = createJsonReader(fetcher);
  return sourceLoader({
    'next/server': { NextResponse: TestResponse },
    './read-transport.ts': { readPublicJSON: (url, options) => read(url, { ...options, timeoutMs: 20, maxAttempts: 1 }) },
  })('src/app/api/market/prices/route.ts').GET;
}
const request = signal => new Request('https://app.invalid/api/market/prices', { signal });
for (const phase of ['headers', 'body']) test(`R3: ${phase} timeout stays unknown and becomes 504`, async () => {
  let signal;
  const get = await harness(async (_url, init) => {
    signal = init.signal;
    return phase === 'headers' ? new Promise(() => {}) : { status: 200, json: () => new Promise(() => {}) };
  });
  const response = await get(request());
  assert.equal(response.status, 504); assert.equal(signal.aborted, true);
  const body = await response.json(); assert.equal(body.prices, null); assert.equal(body.read.state, 'unknown');
  assert.equal(body.read.reason, 'timeout'); assert.equal(response.headers.get('cache-control'), 'no-store');
});
for (const status of [401, 403, 500, 503]) test(`R3: upstream ${status} is unavailable without body details or fallback`, async () => {
  let calls = 0;
  const get = await harness(async url => {
    calls++; assert.equal(new URL(url).hostname, 'api.coingecko.com');
    return new Response('PRIVATE_PROVIDER_BODY', { status });
  });
  const response = await get(request()); assert.equal(response.status, 503); assert.equal(calls, 1);
  const text = await response.text(); assert.doesNotMatch(text, /PRIVATE_PROVIDER_BODY/);
  const body = JSON.parse(text); assert.equal(body.prices, null); assert.equal(body.read.status, status);
});
test('R3: malformed JSON and network failure cannot become a price or a timeout', async () => {
  for (const fetcher of [async () => new Response('{'), async () => { throw new Error('PRIVATE_NETWORK_ERROR'); }]) {
    const get = await harness(fetcher); const response = await get(request()); assert.equal(response.status, 503);
    const text = await response.text(); assert.doesNotMatch(text, /PRIVATE_NETWORK_ERROR/);
    const body = JSON.parse(text); assert.equal(body.prices, null); assert.notEqual(body.read.reason, 'timeout');
  }
});
test('R3: Retry-After is preserved and suppresses immediate retries', async () => {
  let calls = 0;
  const get = await harness(async () => { calls++; return new Response(null, { status: 429, headers: { 'Retry-After': '30' } }); });
  for (let i = 0; i < 2; i++) {
    const response = await get(request()); assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get('retry-after')) > 0); assert.equal((await response.json()).prices, null);
  }
  assert.equal(calls, 1);
});
test('R3: pre-cancelled request makes no IO and returns 499, not 504', async () => {
  let calls = 0; const get = await harness(async () => { calls++; throw new Error('Unexpected IO'); });
  const control = new AbortController(); control.abort();
  assert.equal((await get(request(control.signal))).status, 499); assert.equal(calls, 0);
});
test('R3: complete fresh observations alone succeed with no-store', async () => {
  const get = await harness(async url => Response.json(Object.fromEntries(new URL(url).searchParams.get('ids').split(',').map(id => [id,
    { usd: 1, usd_24h_change: 0, usd_24h_vol: 2, last_updated_at: Math.floor(Date.now() / 1000) }]))));
  const response = await get(request()); assert.equal(response.status, 200);
  const body = await response.json(); assert.equal(body.currency, 'USD'); assert.equal(body.indicative, true);
  assert.equal(body.read.state, 'confirmed'); assert.equal(Object.keys(body.prices).length, 8);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await get(request())).status, 200);
});
// Timer/abort listener cleanup, JSON deadline and late-response invalidation are
// additionally exercised by src/lib/data/read-transport.test.ts, not source regex.
