// Lightweight mutation tests for the EXECUTABLE CASES, not a mock product PASS.
// No server/browser/PostgreSQL/network is started; these doubles test the oracles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crossAccountUuidCase, forgedBodyCase, realCloseCase, adminCase,
  interleavedBacktestCase, profileUnavailableCase, clientServiceMarkerCase, securityCases } from './security-cases.mjs';

const copy = value => structuredClone(value);
const response = (status, body) => ({ status, body, cache: 'private, no-store' });
const ids = { A: 'aaaaaaaa-0000-4000-8000-000000000001', B: 'bbbbbbbb-0000-4000-8000-000000000002', Free: 'ffffffff-0000-4000-8000-000000000003' };
const body = { pair: 'BTC/USDT', strategy: 'dca', startDate: '2026-01-01', endDate: '2026-02-01', capital: 10000, timeframe: '4h' };
const notReady = error => error.code === 'PRECONDITION_NOT_READY';

function rig(mutation = '') {
  const states = Object.fromEntries(Object.entries(ids).map(([label, id]) => [id, {
    profile: { id, role: 'user', plan: label === 'Free' ? 'free' : 'pro', daily_trades_used: 0, daily_trades_reset_at: null },
    settings: { user_id: id }, trades: [], intents: [], executions: [],
  }]));
  const system = { id: 1, trading_halted: false };
  const requests = []; let profileFault = false, held, capture, release, firstBacktest;
  const ctx = {
    backend: { admin: { connectionParameters: { host: '127.0.0.1', port: 5643, database: 'midas_ci' },
      async query(sql, args) {
        if (sql.includes('T2_SECURITY_SNAPSHOT')) return { rows: [{ state: copy(states[args[0]]) }] };
        if (sql.includes('T2_SYSTEM')) return { rows: [{ state: copy(system) }] };
        if (sql.includes('T2_REAL_FIXTURE')) {
          states[args[1]].trades.push({ id: args[0], user_id: args[1], is_paper_trade: false, status: 'open' });
          return { rows: [] };
        }
        if (sql.includes('T2_REAL_CLEANUP')) {
          if (mutation !== 'cleanup-lost') states[args[1]].trades = states[args[1]].trades.filter(t => t.id !== args[0]);
          return { rows: [] };
        }
        throw new Error('Unexpected SQL in lightweight fixture');
      },
    } },
    fixtures: { reads: [] }, row: {},
    barrier: {
      arm(method, pathname) {
        assert.equal(method, 'POST'); assert.equal(pathname, '/api/backtest/run');
        held = new Promise(resolve => { capture = resolve; });
        const released = new Promise(resolve => { release = resolve; });
        firstBacktest = { released, waiting: true };
        return { held, release() { requests.push('release-A'); release(); } };
      },
    },
    security: { disposable: true, actors: {}, backtestBody: copy(body),
      async withProfileUnavailable(_id, fn) {
        profileFault = true;
        try { if (mutation !== 'fault-noop') await fn(); }
        finally { profileFault = false; requests.push('fault-restored'); }
      },
    },
  };
  function backtest(request) {
    return response(200, { currency: 'USDT', pnl_basis: 'net', coverage: { complete: true }, result: {
      config: { symbol: request.pair, strategy: request.strategy, start_date: request.startDate, end_date: request.endDate,
        timeframe: request.timeframe ?? '4h', initial_capital: request.capital ?? 10000, leverage: 1 },
      summary: { total_trades: 1 }, trades: [], equity_curve: [{ timestamp: 1767225600000, value: request.capital ?? 10000 }],
    } });
  }
  for (const [label, id] of Object.entries(ids)) {
    ctx.security.actors[label] = { id,
      async call(url, options) {
        const request = options?.body ? JSON.parse(options.body) : undefined;
        const pathname = url.split('?')[0]; requests.push({ label, url, request });
        if (pathname === '/api/paper/trades' && options?.method === 'POST') {
          if (Object.keys(request).some(k => !['operation_id', 'pair', 'side', 'quoteAmount', 'stopLossPct', 'takeProfitPct'].includes(k))) {
            if (mutation === 'forged-accepted') return response(201, { success: true });
            if (mutation === 'forged-mutates') states[id].profile.role = 'super_admin';
            return response(400, { error: 'strict' });
          }
          const found = Object.values(states).flatMap(s => s.intents).find(i => i.idempotency_key === request.operation_id);
          if (found) {
            if (found.user_id === id || mutation === 'foreign-replay') {
              const payload = { ...found.exchange_response, replayed: true };
              return response(200, mutation === 'reordered-receipt' ? Object.fromEntries(Object.entries(payload).reverse()) : payload);
            }
            if (mutation === 'foreign-refusal-rewrite') states[ids.A].intents[0].exchange_response.fees = 99;
            return response(503, { success: false, state: 'reconciliation_required', trade_id: null });
          }
          const tradeId = randomUUID();
          const receipt = { success: true, trade_id: tradeId, operation_id: request.operation_id, order_id: `PAPER-${request.operation_id}`,
            state: 'paper_executed', audit_status: 'recorded', is_paper: true, executed_price: 100.05, executed_quantity: 0.9995, fees: 0.1, timestamp: 1791856800000 };
          const owner = mutation === 'counter-owner' && label === 'B' ? ids.A : id;
          states[owner].trades.push({ id: tradeId, user_id: owner, is_paper_trade: true, status: 'open' });
          states[owner].intents.push({ id: randomUUID(), user_id: owner, idempotency_key: request.operation_id, status: 'confirmed', exchange_response: copy(receipt) });
          states[owner].executions.push({ id: randomUUID(), user_id: owner, action: 'paper_executed' });
          return response(201, receipt);
        }
        if (pathname === '/api/paper/trades') {
          assert.ok(!url.includes('limit=200'), 'Canonical pagination maximum is 100');
          return response(200, { trades: copy((mutation === 'history-leak' ? states[ids.A] : states[id]).trades), stats: { total: states[id].trades.length } });
        }
        if (pathname.endsWith('/close')) {
          const tradeId = pathname.split('/').at(-2);
          const trade = Object.values(states).flatMap(s => s.trades).find(t => t.id === tradeId);
          if (mutation === 'real-close-mutates' && !trade.is_paper_trade) trade.status = 'closed';
          if (mutation === 'close-accepted') return response(200, { success: true, trade: copy(trade) });
          if (mutation === 'close-leak') return response(503, { code: 'RECONCILIATION_REQUIRED', trade_id: tradeId });
          return response(503, { code: 'RECONCILIATION_REQUIRED', state: 'reconciliation_required' });
        }
        if (pathname === '/api/backtest/run') {
          if (profileFault) {
            if (mutation === 'profile-empty-success') return backtest(request);
            if (mutation === 'profile-wrong-error') return response(503, { code: 'HISTORY_INCOMPLETE' });
            return response(503, { code: 'PROFILE_UNAVAILABLE' });
          }
          if (label === 'Free') {
            if (mutation === 'free-fetches') ctx.fixtures.reads.push('historical');
            if (mutation === 'free-forged-pro') return backtest(request);
            return response(403, { code: 'PLAN_REQUIRED' });
          }
          if (mutation === 'backtest-mutates') states[id].profile.daily_trades_used++;
          if (mutation === 'backtest-strict') return response(400, { error: 'unknown fields' });
          ctx.fixtures.reads.push('historical');
          const value = backtest(mutation === 'mixed-result' && label === 'B' ? { ...request, capital: 10000 } : request);
          if (mutation === 'mixed-equity' && label === 'B') value.body.result.equity_curve[0].value = 10000;
          if (mutation === 'missing-cache') delete value.cache;
          if (firstBacktest?.waiting) {
            firstBacktest.waiting = false; capture(copy(value)); requests.push('A-held');
            await firstBacktest.released; requests.push('A-delivered');
          } else if (held && label === 'B') {
            requests.push('B-delivered');
            if (mutation === 'B-transport-error') throw new Error('Synthetic B transport failed');
          }
          return value;
        }
        if (pathname.startsWith('/api/admin/')) {
          if (mutation === 'admin-mutates') system.trading_halted = true;
          return response(mutation === 'admin-accepted' ? 200 : 403, { error: 'forbidden' });
        }
        if (pathname === '/api/trade/execute') return response(mutation === 'niyama-open' ? 200 : 403, {});
        throw new Error('Unexpected app request');
      },
      async rest(url, options) {
        if (url.startsWith('/rest/v1/rpc/')) return response(mutation === 'rpc-granted' ? 400 : 403, {});
        if (url.startsWith('/rest/v1/profiles')) {
          if (mutation === 'rls-escalates') { states[id].profile.role = 'super_admin'; return response(200, []); }
          return response(403, {});
        }
        const tradeId = new URL('http://local.invalid' + url).searchParams.get('id').slice(3);
        const own = states[id].trades.find(t => t.id === tradeId);
        const foreign = Object.values(states).flatMap(s => s.trades).find(t => t.id === tradeId);
        if (options?.method === 'PATCH') {
          if (mutation === 'rls-update') foreign.status = 'closed';
          return response(200, []);
        }
        return response(200, copy(own ? [own] : mutation === 'rls-read' ? [foreign] : []));
      },
    };
  }
  return { ctx, states, requests, system };
}

test('import and missing capabilities never start work or report PASS', async () => {
  const empty = { row: {} };
  await assert.rejects(securityCases(empty), notReady);
  assert.deepEqual(empty.row, {});
  const { ctx, requests } = rig();
  ctx.backend.admin.connectionParameters.host = 'example.invalid';
  await assert.rejects(realCloseCase(ctx), notReady);
  assert.equal(requests.length, 0);
});

test('separate identities and server-side ordinary profiles are preconditions', async () => {
  const { ctx, states } = rig();
  ctx.security.actors.B.id = ids.A;
  await assert.rejects(crossAccountUuidCase(ctx), notReady);
  ctx.security.actors.B.id = ids.B; states[ids.A].profile.role = 'super_admin';
  await assert.rejects(crossAccountUuidCase(ctx), notReady);
});

test('UUID recipe exercises HTTP, RLS, original replay and separate counters', async () => {
  const { ctx, requests } = rig();
  await crossAccountUuidCase(ctx);
  const evidence = ctx.row.security.checks[0];
  for (const id of [ids.A, ids.B]) assert.deepEqual(evidence.after[id], { trades: 1, intents: 1, receipts: 1, executions: 1, dailyUsed: 0 });
  assert.equal(requests.filter(r => r.label === 'B' && r.request?.operation_id).length, 2);
});

test('receipt equality ignores JSON object key order without ignoring any field', () => crossAccountUuidCase(rig('reordered-receipt').ctx));

for (const mutant of ['foreign-replay', 'history-leak', 'rls-read', 'rls-update', 'close-accepted', 'close-leak', 'counter-owner', 'foreign-refusal-rewrite']) {
  test(`UUID oracle rejects ${mutant}`, async () => {
    const { ctx } = rig(mutant);
    await assert.rejects(crossAccountUuidCase(ctx), { name: 'AssertionError' });
    assert.equal(ctx.row.security, undefined);
  });
}

test('forged fields: strict paper, ignored backtest, Free403 before history, real Pro fixture', async () => {
  const { ctx, requests } = rig();
  await forgedBodyCase(ctx);
  assert.equal(requests.filter(r => r.url === '/api/paper/trades').length, 5);
  assert.equal(ctx.fixtures.reads.length, 1);
  assert.equal(ctx.row.security.checks[0].freeHistoryReads, 0);
});

for (const mutant of ['forged-accepted', 'forged-mutates', 'free-fetches', 'free-forged-pro', 'backtest-mutates', 'backtest-strict', 'missing-cache']) {
  test(`forged-body oracle rejects ${mutant}`, async () => {
    const { ctx } = rig(mutant);
    await assert.rejects(forgedBodyCase(ctx), { name: 'AssertionError' });
    assert.equal(ctx.row.security, undefined);
  });
}

test('real-close local row is checked for both identities and removed after success', async () => {
  const { ctx, states } = rig();
  await realCloseCase(ctx);
  assert.equal(states[ids.A].trades.length, 0);
  assert.equal(ctx.row.security.checks[0].niyama, 403);
});

for (const mutant of ['real-close-mutates', 'close-accepted', 'close-leak', 'niyama-open', 'cleanup-lost']) {
  test(`real-close oracle rejects ${mutant}; finally runs on rejection`, async () => {
    const { ctx, states } = rig(mutant);
    await assert.rejects(realCloseCase(ctx), { name: 'AssertionError' });
    assert.equal(ctx.row.security, undefined);
    assert.equal(states[ids.A].trades.length, mutant === 'cleanup-lost' ? 1 : 0);
  });
}

test('ordinary Pro/Free cannot administer or upgrade authority through direct RLS', async () => {
  const { ctx } = rig();
  await adminCase(ctx);
  assert.equal(ctx.row.security.checks[0].id, 'SEC-A1_ADMIN_RLS');
});
for (const mutant of ['admin-accepted', 'admin-mutates', 'rls-escalates', 'rpc-granted']) {
  test(`admin oracle rejects ${mutant}`, async () => {
    const { ctx } = rig(mutant);
    await assert.rejects(adminCase(ctx), { name: 'AssertionError' });
    assert.equal(ctx.row.security, undefined);
  });
}

test('two Pro results delivered B before A retain independent capitals and SQL counters', async () => {
  const { ctx, requests } = rig();
  await interleavedBacktestCase(ctx);
  assert.ok(requests.indexOf('A-held') < requests.indexOf('B-delivered'));
  assert.ok(requests.indexOf('B-delivered') < requests.indexOf('A-delivered'));
  assert.equal(ctx.row.security.checks[0].id, 'SEC-B2_INTERLEAVED_PRO');
});
for (const mutant of ['mixed-result', 'mixed-equity', 'backtest-mutates', 'B-transport-error']) {
  test(`interleaving oracle rejects ${mutant} and releases A on error`, async () => {
    const { ctx, requests } = rig(mutant);
    await assert.rejects(interleavedBacktestCase(ctx), mutant === 'B-transport-error' ? /Synthetic B transport failed/ : { name: 'AssertionError' });
    assert.ok(requests.includes('A-delivered'));
    assert.equal(ctx.row.security, undefined);
  });
}

test('profile storage failure needs exact503 and recovery200 after restoration', async () => {
  const { ctx, requests } = rig();
  await profileUnavailableCase(ctx);
  assert.ok(requests.includes('fault-restored'));
  assert.equal(ctx.fixtures.reads.length, 1);
});
for (const mutant of ['profile-empty-success', 'profile-wrong-error', 'fault-noop']) {
  test(`profile oracle rejects ${mutant}`, async () => {
    const { ctx, requests } = rig(mutant);
    await assert.rejects(profileUnavailableCase(ctx), { name: 'AssertionError' });
    assert.ok(requests.includes('fault-restored'));
    assert.equal(ctx.row.security, undefined);
  });
}

test('missing profile fault transport is explicit PRECONDITION_NOT_READY', async () => {
  const { ctx } = rig();
  delete ctx.security.withProfileUnavailable;
  await assert.rejects(profileUnavailableCase(ctx), notReady);
});

async function chunkRig(contents = 'const safe = 1;') {
  const directory = await mkdtemp(path.join(tmpdir(), 'midas-t2-sec-chunks-'));
  const staticDirectory = path.join(directory, '.next', 'static');
  await mkdir(staticDirectory, { recursive: true });
  const marker = 'midas-synthetic-service-0123456789abcdef0123456789abcdef';
  await writeFile(path.join(staticDirectory, 'synthetic.js'), typeof contents === 'function' ? contents(marker) : contents);
  return { row: {}, security: { clientBuild: { released: true, staticDirectory, sha: 'a'.repeat(40), expectedSha: 'a'.repeat(40), marker, markerInjected: true } } };
}

test('chunk oracle reads only synthetic already-existing static fixture', async () => {
  const ctx = await chunkRig();
  await clientServiceMarkerCase(ctx);
  assert.equal(ctx.row.security.checks[0].files, 1);
  assert.ok(!JSON.stringify(ctx.row).includes(ctx.security.clientBuild.marker));
});
test('missing existing build is explicitly not ready, never a vacuous PASS', async () => {
  const ctx = await chunkRig();
  ctx.security.clientBuild.staticDirectory = path.join(ctx.security.clientBuild.staticDirectory, 'missing', '.next', 'static');
  await assert.rejects(clientServiceMarkerCase(ctx), notReady);
});
for (const [name, transform] of [['raw marker', m => m], ['base64 marker', m => Buffer.from(m).toString('base64')], ['service reference', () => 'SUPABASE_SERVICE_ROLE_KEY']]) {
  test(`chunk oracle rejects ${name} without including marker in the error`, async () => {
    const ctx = await chunkRig(transform);
    await assert.rejects(clientServiceMarkerCase(ctx), error => error.name === 'AssertionError' && !error.message.includes(ctx.security.clientBuild.marker));
    assert.equal(ctx.row.security, undefined);
  });
}
test('stale SHA, absent injection, no chunks and symlink never become PASS', async () => {
  const ctx = await chunkRig();
  ctx.security.clientBuild.expectedSha = 'b'.repeat(40);
  await assert.rejects(clientServiceMarkerCase(ctx), notReady);
  ctx.security.clientBuild.expectedSha = ctx.security.clientBuild.sha;
  ctx.security.clientBuild.markerInjected = false;
  await assert.rejects(clientServiceMarkerCase(ctx), notReady);
  ctx.security.clientBuild.markerInjected = true;
  await symlink(path.join(ctx.security.clientBuild.staticDirectory, 'synthetic.js'), path.join(ctx.security.clientBuild.staticDirectory, 'link.js'));
  await assert.rejects(clientServiceMarkerCase(ctx), notReady);
  const empty = await mkdtemp(path.join(tmpdir(), 'midas-t2-sec-empty-'));
  ctx.security.clientBuild.staticDirectory = path.join(empty, '.next', 'static');
  await mkdir(ctx.security.clientBuild.staticDirectory, { recursive: true });
  await assert.rejects(clientServiceMarkerCase(ctx), notReady);
});
