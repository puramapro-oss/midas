import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../midasquota/build-guard.cjs', import.meta.url), 'utf8');
test('without a process global the guard refuses network without invoking fetch', async () => {
  class Socket { connect() { throw new Error('Unexpected socket'); } }
  const modules = { 'node:fs': { promises: {} }, 'node:path': path, 'node:net': { Socket } };
  let calls = 0;
  const context = vm.createContext({ URL, Buffer, require: name => modules[name],
    fetch: async () => { calls += 1; return 200; } });
  vm.runInContext(source, context);
  for (const url of ['https://api.binance.com/api/v3/aggTrades', 'https://127.0.0.1:4612/auth/v1/user', 'https://foreign.invalid']) {
    await assert.rejects(context.fetch(url), /External fetch disabled/);
  }
  assert.equal(calls, 0);
});

test('Auth opt-in opens only the reserved same-origin TLS endpoint', async () => {
  for (const enabled of ['0', '1']) {
    class Socket { connect() { return this; } }
    const modules = { 'node:fs': { promises: {} }, 'node:path': path, 'node:net': { Socket } };
    const context = vm.createContext({ URL, Buffer, __dirname: '/local/tests/midasquota',
      process: { argv: ['node', 'ordinary'], env: { MIDAS_LOCAL_AUTH: enabled } }, require: name => modules[name], fetch: async () => 200 });
    vm.runInContext(source, context);
    if (enabled === '1') assert.equal(await context.fetch('https://127.0.0.1:4612/auth/v1/user'), 200);
    else await assert.rejects(context.fetch('https://127.0.0.1:4612/auth/v1/user'), /disabled/);
    for (const url of ['https://localhost:4612', 'http://127.0.0.1:4643', 'http://127.0.0.1:4644', 'http://127.0.0.1:5643', 'https://foreign.invalid']) {
      await assert.rejects(context.fetch(url), /disabled/);
    }
  }
});

test('raw market opt-in redirects only exact read paths; no provider fallback', async () => {
  for (const flags of [{}, { MIDAS_LOCAL_AUTH: '1' }, { MIDAS_LOCAL_MARKET_FIXTURES: '1' }, { MIDAS_LOCAL_AUTH: '1', MIDAS_LOCAL_MARKET_FIXTURES: '1' }]) {
    class Socket { connect() { return this; } }
    const modules = { 'node:fs': { promises: {} }, 'node:path': path, 'node:net': { Socket } };
    const calls = [];
    const context = vm.createContext({ URL, Buffer, __dirname: '/local/tests/midasquota', process: { argv: ['node', 'ordinary'], env: flags },
      require: name => modules[name], fetch: async (...args) => { calls.push(args); return 200; } });
    vm.runInContext(source, context);
    const quote = 'https://api.kraken.com/0/public/Trades?pair=XBTUSDT&count=1';
    if (Object.keys(flags).length === 2) {
      assert.equal(await context.fetch(quote), 200);
      assert.equal(calls[0][0], 'https://127.0.0.1:4612/market-fixture/kraken/0/public/Trades?pair=XBTUSDT&count=1');
      assert.equal(calls[0][1].redirect, 'error');
    } else await assert.rejects(context.fetch(quote), /disabled/);
    const count = calls.length;
    for (const url of [quote.replace('api.kraken.com', 'private.invalid'), quote.replace('/public/Trades', '/private/Balance'), quote.replace('https:', 'http:')]) await assert.rejects(context.fetch(url), /disabled/);
    await assert.rejects(context.fetch(quote, { method: 'POST' }), /disabled/);
    assert.equal(calls.length, count);
  }
});
