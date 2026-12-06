async function runTests() {
const { test } = await import('node:test');
const { default: assert } = await import('node:assert/strict');
const { readFileSync } = await import('node:fs');
const { default: vm } = await import('node:vm');

function worker() {
  const listeners = new Map(), stores = new Map(), requests = [];
  let offline = false, account = 'synthetic-a', cacheControl = 'public, max-age=3600';
  const key = (request) => typeof request === 'string' ? request : request.url;
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async match(req) { return store.get(key(req))?.clone(); },
        async put(req, response) { store.set(key(req), response.clone()); },
        async addAll(paths) { for (const path of paths) store.set(path, new Response('Public offline shell')); },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match(req) { for (const store of stores.values()) if (store.has(key(req))) return store.get(key(req)).clone(); },
  };
  const fetch = async (req, options) => {
    requests.push({ req, options });
    if (offline) throw new Error('synthetic offline');
    return new Response(account, { headers: { 'Cache-Control': cacheControl } });
  };
  vm.runInNewContext(readFileSync(`${__dirname}/sw.js`, 'utf8'), {
    URL, Response, Headers, Date, caches, fetch,
    self: { location: { origin: 'https://midas.test' }, addEventListener: (event, callback) => listeners.set(event, callback), skipWaiting() {}, clients: { claim() {} } },
  });
  return {
    stores, requests, caches,
    setState(state) { ({ offline = offline, account = account, cacheControl = cacheControl } = state); },
    async lifecycle(name) { const pending = []; listeners.get(name)({ waitUntil(promise) { pending.push(promise); } }); await Promise.all(pending); },
    async request(path, extra = {}) {
      let response;
      listeners.get('fetch')({ request: { url: new URL(path, 'https://midas.test').href, method: 'GET', ...extra }, respondWith(promise) { response = promise; } });
      return response ? await response : undefined;
    },
  };
}
test('account A data is never cached or returned to B after logout/offline', async () => {
  const sw = worker(); sw.setState({ cacheControl: 'private, no-store' });
  for (const path of ['/api/legal/my-data', '/api/portfolio', '/api/private.png', '/api/private?file=x.png']) {
    assert.equal(await (await sw.request(path)).text(), 'synthetic-a');
    sw.setState({ offline: true, account: 'synthetic-b' });
    const response = await sw.request(path);
    assert.equal(response.status, 503, path);
    assert.doesNotMatch(await response.text(), /synthetic-a/);
    sw.setState({ offline: false, account: 'synthetic-a' });
  }
  assert.equal(sw.stores.size, 0);
  assert.ok(sw.requests.every(({ options }) => options?.cache === 'no-store'));
});
test('activation purges every legacy MIDAS cache including private data and leaves other apps intact', async () => {
  const sw = worker();
  for (const name of ['midas-v1-static', 'midas-v1-api', 'midas-v1-trading', 'other-app']) {
    await (await sw.caches.open(name)).put('/private', new Response('synthetic-a'));
  }
  await sw.lifecycle('install'); await sw.lifecycle('activate');
  assert.deepEqual([...sw.stores.keys()].sort(), ['midas-v3-static', 'other-app']);
});
test('only known same-origin public assets use Cache Storage', async () => {
  const sw = worker();
  for (const path of ['https://third.invalid/picture.png', '/dashboard/private.png', '/private.json', '/next.svg?user=synthetic-a']) {
    assert.equal(await sw.request(path), undefined, path);
  }
  assert.equal(sw.stores.size, 0);
  await sw.request('/_next/static/chunk.js');
  const count = sw.requests.length;
  assert.equal(await (await sw.request('/_next/static/chunk.js')).text(), 'synthetic-a');
  assert.equal(sw.requests.length, count);
});
test('static responses marked private or no-store are not cached', async () => {
  for (const header of ['private', 'public, no-store']) {
    const sw = worker(); sw.setState({ cacheControl: header });
    await sw.request('/next.svg'); await sw.request('/next.svg');
    assert.equal(sw.requests.length, 2);
    assert.equal([...sw.stores.values()].reduce((count, store) => count + store.size, 0), 0);
  }
});
test('offline navigation uses only the public shell; mutation requests are not intercepted', async () => {
  const sw = worker(); await sw.lifecycle('install');
  await (await sw.caches.open('other-app')).put('/offline', new Response('synthetic private other app'));
  sw.setState({ offline: true });
  assert.equal(await (await sw.request('/dashboard', { mode: 'navigate' })).text(), 'Public offline shell');
  assert.equal(await sw.request('/api/account/delete', { method: 'POST' }), undefined);
});
}
void runTests();
