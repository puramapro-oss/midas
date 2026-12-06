import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { committedSource } from './committed-source.mjs';

const subject = committedSource('tests/midasquota/build-guard.cjs');
console.log(`QA_SUBJECT ${subject.sha} ${subject.subject} ${subject.blob}`);

// Every I/O primitive is inert. Even a failing guard cannot read an environment
// file, open a socket or issue an HTTP request in these tests.
function sandbox() {
  const calls = { read: 0, socket: 0, fetch: 0 };
  const read = () => { calls.read += 1; return 'synthetic-fixture'; };
  const fs = {
    readFileSync: read,
    readFile: (_file, callback) => callback(null, read()),
    createReadStream: read,
    promises: { readFile: async () => read() },
  };
  class Socket {
    connect() { calls.socket += 1; return this; }
  }
  const modules = new Map([
    ['node:fs', fs], ['node:fs/promises', fs.promises],
    ['node:path', path], ['node:net', { Socket }],
  ]);
  const context = vm.createContext({
    URL, Buffer,
    require(name) {
      assert.ok(modules.has(name), `Unmodelled dependency: ${name}`);
      return modules.get(name);
    },
    fetch: async () => { calls.fetch += 1; return { ok: true }; },
  });
  vm.runInContext(subject.source, context, { filename: subject.subject, timeout: 1000 });
  return { fs, Socket, context, calls };
}

test('guard rejects a synchronous .env filename before the I/O primitive', () => {
  const { fs, calls } = sandbox();
  assert.throws(() => fs.readFileSync('/synthetic/.env.local'), /disabled/i);
  assert.equal(calls.read, 0);
});

test('guard permits an ordinary source read in the inert harness', () => {
  const { fs, calls } = sandbox();
  assert.equal(fs.readFileSync('/synthetic/source.ts'), 'synthetic-fixture');
  assert.equal(calls.read, 1);
});

test('guard rejects asynchronous .env reads before the I/O primitive', async () => {
  const { fs, calls } = sandbox();
  await assert.rejects(fs.promises.readFile('/synthetic/.env.local'), /disabled/i);
  assert.equal(calls.read, 0);
});

test('guard rejects callback .env reads before the I/O primitive', async () => {
  const { fs, calls } = sandbox();
  await assert.rejects(new Promise((resolve, reject) => {
    fs.readFile('/synthetic/.env.local', (error, data) => error ? reject(error) : resolve(data));
  }), /disabled/i);
  assert.equal(calls.read, 0);
});

test('guard rejects Buffer .env paths before the I/O primitive', () => {
  const { fs, calls } = sandbox();
  assert.throws(() => fs.readFileSync(Buffer.from('/synthetic/.env.local')), /disabled/i);
  assert.equal(calls.read, 0);
});

test('guard decodes file URLs before checking the .env basename', () => {
  const { fs, calls } = sandbox();
  assert.throws(() => fs.readFileSync(new URL('file:///synthetic/%2eenv.local')), /disabled/i);
  assert.equal(calls.read, 0);
});

test('guard rejects .env read streams before the I/O primitive', () => {
  const { fs, calls } = sandbox();
  assert.throws(() => fs.createReadStream('/synthetic/.env.local'), /disabled/i);
  assert.equal(calls.read, 0);
});

test('guard rejects an external database hostname without opening a socket', () => {
  const { Socket, calls } = sandbox();
  assert.throws(() => new Socket().connect({ host: 'database.example.invalid', port: 5432 }), /disabled/i);
  assert.equal(calls.socket, 0);
});

test('guard rejects a non-reserved loopback PostgreSQL port', () => {
  const { Socket, calls } = sandbox();
  assert.throws(() => new Socket().connect({ host: '127.0.0.1', port: 5432 }));
  assert.equal(calls.socket, 0);
});

test('guard rejects an implicit localhost database connection', () => {
  const { Socket, calls } = sandbox();
  assert.throws(() => new Socket().connect({ port: 5432 }));
  assert.equal(calls.socket, 0);
});

test('guard rejects a Unix database socket outside the exclusive test cluster', () => {
  const { Socket, calls } = sandbox();
  assert.throws(() => new Socket().connect({ path: '/synthetic/foreign-cluster/.s.PGSQL.5432' }));
  assert.equal(calls.socket, 0);
});

test('guard rejects external fetch without calling the HTTP primitive', async () => {
  const { context, calls } = sandbox();
  await assert.rejects(context.fetch('https://database.example.invalid'), /disabled/i);
  assert.equal(calls.fetch, 0);
});

test('guard rejects HTTP to a loopback service outside the reserved fixture port', async () => {
  const { context, calls } = sandbox();
  await assert.rejects(context.fetch('http://127.0.0.1:5432'));
  assert.equal(calls.fetch, 0);
});
