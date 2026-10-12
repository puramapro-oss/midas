import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../midasquota/build-guard.cjs', import.meta.url), 'utf8');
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
