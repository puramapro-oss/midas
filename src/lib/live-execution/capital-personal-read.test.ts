import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import { test } from 'node:test';

// Node 24 runtime with the repository's Node 20 type declarations.
const { registerHooks } = nodeModule as unknown as { registerHooks(options: {
  resolve(specifier: string, context: unknown, next: (specifier: string, context: unknown) => unknown): unknown;
}): { deregister(): void } };
const hooks = registerHooks({ resolve(specifier, context, next) {
  return specifier === 'server-only' ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(specifier, context);
} });
const { probeCapitalPersonalRead } = await import('./capital-personal-read.ts');
hooks.deregister();

const env = { MIDAS_CAPITAL_API_KEY: 'synthetic-key', MIDAS_CAPITAL_IDENTIFIER: 'synthetic-user',
  MIDAS_CAPITAL_API_PASSWORD: 'synthetic-password', MIDAS_CAPITAL_ACCOUNT_ID: '90071992547409931' };
const account = { accountId: env.MIDAS_CAPITAL_ACCOUNT_ID, status: 'ENABLED', balance: { available: 81731 } };
const headers = { CST: 'synthetic-cst', 'X-SECURITY-TOKEN': 'synthetic-token' };
const profile = { currentAccountId: account.accountId, accounts: [account], dealingEnabled: true };
const login = () => Response.json(profile, { headers });

test('only authenticates on the live host and reads the bound account without projecting rights or data', async () => {
  const calls: [string, RequestInit][] = [];
  const result = await probeCapitalPersonalRead(env, async (url, init) => {
    calls.push([String(url), init!]);
    return calls.length === 1 ? login() : Response.json({ accounts: [{ accountId: 'other' }, account] });
  });
  assert.deepEqual(calls.map(([url, init]) => [url, init.method]), [
    ['https://api-capital.backend-capital.com/api/v1/session', 'POST'],
    ['https://api-capital.backend-capital.com/api/v1/accounts', 'GET'],
  ]);
  const [[, auth], [, read]] = calls;
  for (const [, init] of calls) {
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal instanceof AbortSignal);
  }
  assert.equal(read.signal, auth.signal);
  assert.deepEqual(auth.headers, { 'X-CAP-API-KEY': env.MIDAS_CAPITAL_API_KEY, 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(String(auth.body)), { identifier: env.MIDAS_CAPITAL_IDENTIFIER, password: env.MIDAS_CAPITAL_API_PASSWORD });
  assert.deepEqual(read.headers, headers);
  assert.equal(read.body, undefined);
  assert.deepEqual(result, { status: 'up', latencyMs: result.latencyMs, checks: ['session', 'account'],
    evidence: 'authenticated_read_only_get', permissions: { trading: 'unknown', funding: 'unknown', withdrawals: 'unknown' } });
});

test('missing or ambiguous vault binding never starts a session', async () => {
  let calls = 0;
  const request = async () => { calls++; return login(); };
  for (const key of Object.keys(env)) {
    assert.equal((await probeCapitalPersonalRead({ ...env, [key]: ' ' }, request)).status, 'not_configured');
  }
  assert.equal((await probeCapitalPersonalRead({}, request)).status, 'not_configured');
  assert.equal((await probeCapitalPersonalRead({ ...env, MIDAS_CAPITAL_ACCOUNT_ID: ' ' + account.accountId }, request)).status, 'down');
  assert.equal(calls, 0);
});

test('rejects wrong or ambiguous sessions before sending any session headers', async () => {
  for (const response of [
    Response.json({ ...profile, currentAccountId: '90071992547409932' }, { headers }),
    Response.json({ ...profile, currentAccountId: Number(account.accountId) }, { headers }),
    Response.json({ ...profile, accounts: [] }, { headers }),
    Response.json({ ...profile, accounts: [account, account] }, { headers }),
    Response.json(profile, { headers: { CST: 'synthetic-cst' } }),
    Response.json(profile, { headers: { 'X-SECURITY-TOKEN': 'synthetic-token' } }),
    Response.redirect('https://example.invalid'), new Response('synthetic-error', { status: 401 }),
    new Response('not json', { headers }),
  ]) {
    let calls = 0;
    const result = await probeCapitalPersonalRead(env, async () => { calls++; return response; });
    assert.equal(calls, 1);
    assert.equal(result.status, 'down');
    assert.ok(!JSON.stringify(result).includes('synthetic'));
  }
});

test('requires a unique enabled bound account and redacts transport, timeout and provider failures', async () => {
  for (const response of [
    Response.json({ accounts: [{ ...account, accountId: 'other' }] }),
    Response.json({ accounts: [{ ...account, status: 'DISABLED' }] }),
    Response.json({ accounts: [account, account] }), Response.json({}), new Response('not json'),
    Response.redirect('https://example.invalid'), new Response('synthetic-error', { status: 429 }),
    new DOMException('synthetic-error', 'TimeoutError'),
  ]) {
    let calls = 0;
    const result = await probeCapitalPersonalRead(env, async () => {
      if (++calls === 1) return login();
      if (response instanceof Error) throw response;
      return response;
    });
    assert.equal(calls, 2);
    assert.equal(result.status, 'down');
    assert.equal(result.evidence, 'none');
    assert.deepEqual(result.checks, []);
    assert.ok(!JSON.stringify(result).includes('synthetic'));
  }
});
