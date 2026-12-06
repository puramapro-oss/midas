import test from 'node:test';
import assert from 'node:assert/strict';
import { PAPER_CASES, requireCaseContext, retryAfterOracle, assertUnknownUi, assertRefusal,
  assertOpenOnce, assertCloseOnce, assertSameMutation, assertLateIdentity, assertRecoveredReceipt,
  runPaperFaultCase } from './cases.mjs';
import { SNAPSHOT_SQL, snapshotPaper, assertRollback, assertDisposableDatabase, rollbackDdl,
  withRollbackFixture, createPaperFixtureModel } from './rollback-fixture.mjs';

const { A, B, OP, TRADE, clone, intent, target, before, opened, closed, unknown, request, recovered, late, modelAdmin } = createPaperFixtureModel();
const NAME = 't3_pm_' + 'a'.repeat(32);
const caseOf = id => PAPER_CASES.find(c => c.id === id);

test('catalog is immutable, unique and covers all 25 assigned continuations', () => {
  assert.equal(PAPER_CASES.length, 25); assert.equal(new Set(PAPER_CASES.map(c => c.id)).size, 25);
  assert.ok(Object.isFrozen(PAPER_CASES) && PAPER_CASES.every(Object.isFrozen));
  assert.equal(PAPER_CASES.filter(c => c.kind === 'identity').length, 4);
  assert.equal(PAPER_CASES.filter(c => c.kind === 'rollback').length, 3);
});
test('missing adapter is PRECONDITION_NOT_READY before any preparation', async () => {
  let calls = 0;
  await assert.rejects(runPaperFaultCase({ fixtures: { pm: { prepare() { calls++; } } } }, PAPER_CASES[0]), { code: 'PRECONDITION_NOT_READY' });
  assert.equal(calls, 0);
  assert.throws(() => requireCaseContext({}, { ...PAPER_CASES[0] }), /unknown case/);
});
for (const [header, expected] of [['2', 2000], ['0', 0], ['999999999999999999999999999999999999', 3000],
  ['Wed, 14 Oct 2026 12:00:02 GMT', 2000], ['Wed, 14 Oct 2026 11:59:00 GMT', 0],
  ['Wed, 14 Oct 2026 12:10:00 GMT', 3000], ['-1', null], ['1.5', null], ['Infinity', null],
  ['1e3', null], ['', null], [null, null], ['Tue, 14 Oct 2026 12:00:02 GMT', null]]) {
  test(`Retry-After ${JSON.stringify(header)} is bounded or rejected`, () => {
    assert.equal(retryAfterOracle(header, Date.parse('2026-10-14T12:00:00Z'), 3000), expected);
  });
}
test('Retry-After requires an explicit positive safe bound', () => {
  for (const cap of [0, -1, Infinity, 1.5]) assert.throws(() => retryAfterOracle('1', 0, cap));
  assert.equal(retryAfterOracle('2', 0, 2501), 2000);
  assert.equal(retryAfterOracle('3', 0, 2501), 2501);
});
test('unknown retains identity and verified total; unavailable cannot become zero', () => {
  assertUnknownUi(unknown(), target);
  assertUnknownUi({ ...unknown(), portfolioState: 'unavailable', displayedTotal: null }, target);
  for (const delta of [{ confirmation: true }, { uncertainId: 'new-op' }, { automaticMutations: 1 },
    { manualRecoveryAvailable: false }, { portfolioState: 'unavailable', displayedTotal: 0 }, { displayedTotal: 0 }]) {
    assert.throws(() => assertUnknownUi({ ...unknown(), ...delta }, target));
  }
});
test('refusal permits one blocked audit, never execution or quota consumption', () => {
  const b = before(), a = clone(b);
  a.audits.push({ id: 'blocked', action: 'blocked_by_simulation' }); assertRefusal(b, a);
  a.audits[1].action = 'paper_executed'; assert.throws(() => assertRefusal(b, a));
  a.audits.pop(); a.profile.daily_trades_used++; assert.throws(() => assertRefusal(b, a));
});
test('F01 committed open and close preserve ledger and charge each fee once', () => {
  assert.equal(assertOpenOnce(before(), opened(), intent).id, TRADE);
  assert.equal(assertCloseOnce(opened(), closed(), TRADE).fees, .20005);
  assertRecoveredReceipt(recovered(), opened(), target, true);
  const t = { ...target, mutation: 'close' }; assertRecoveredReceipt(recovered(t), closed(), t, true);
});
for (const [name, corrupt] of [
  ['second trade', s => s.trades.push(clone(s.trades[1]))],
  ['duplicate intent', s => s.intents.push(clone(s.intents[1]))],
  ['duplicate business audit', s => s.audits.push(clone(s.audits[1]))],
  ['second quota charge', s => s.profile.daily_trades_used++],
  ['missing quota charge', s => s.profile.daily_trades_used--],
  ['wrong fees', s => s.trades[1].fees = .2],
  ['changed input', s => s.intents[1].request_payload.decision.manual_intent.quoteAmount = 101],
  ['wrong receipt identity', s => s.intents[1].exchange_response.operation_id = B],
  ['history mutation', s => s.trades[0].pnl = 999],
  ['foreign audit', s => s.audits[1].user_id = B],
  ['different settings', s => s.settings.paper_capital = 20000],
  ['changed authority', s => s.profile.plan = 'enterprise'],
  ['wrong pair', s => s.trades[1].pair = 'ETH/USDT'],
  ['wrong side', s => s.trades[1].side = 'sell'],
]) test(`open assertion rejects ${name}`, () => {
  const s = opened(); corrupt(s); assert.throws(() => assertOpenOnce(before(), s, intent));
});
for (const [name, corrupt] of [
  ['fee twice', s => s.trades[1].fees = .30005],
  ['net mislabeled gross', s => s.trades[1].pnl = -.25005],
  ['opening receipt changed', s => s.intents[1].exchange_response.timestamp++],
  ['extra close audit', s => s.audits.push(clone(s.audits[2]))],
  ['extra quota', s => s.profile.daily_trades_used++],
  ['foreign close', s => s.trades[1].user_id = B],
  ['quota reset changed', s => s.profile.daily_trades_reset_at = null],
  ['authority changed', s => s.profile.plan = 'enterprise'],
]) test(`close assertion rejects ${name}`, () => {
  const s = closed(); corrupt(s); assert.throws(() => assertCloseOnce(opened(), s, TRADE));
});
test('recovery is the same POST and durable identity owned by A', () => {
  assertSameMutation(request(), request(), target);
  for (const delta of [{ method: 'GET' }, { userId: B }, { body: { ...intent, operation_id: B } }, { path: '/api/trade/execute' }]) {
    assert.throws(() => assertSameMutation(request(), { ...request(), ...delta }, target));
  }
});
test('a recovered HTTP receipt must exactly match SQL and the active owner', () => {
  for (const corrupt of [r => r.response.body.timestamp++, r => r.response.body.operation_id = B,
    r => r.response.body = { replayed: true }, r => r.ui.currentUserId = B]) {
    const r = recovered(); corrupt(r); assert.throws(() => assertRecoveredReceipt(r, opened(), target, true));
  }
});
for (const mutation of ['open', 'close']) for (const transition of ['switch_to_b', 'expire_without_refresh']) {
  test(`late ${mutation} after ${transition} requires delivered POST and isolated A`, () => {
    const t = { ...target, mutation }, e = late(t, transition), spec = { transition };
    assertLateIdentity(e, t, spec);
    assert.throws(() => assertLateIdentity({ ...e, transport: { ...e.transport, outcome: 'CANCELLED_BEFORE_DELIVERY' } }, t, spec), { code: 'PRECONDITION_NOT_READY' });
    for (const delta of [{ deliveredAt: 1 }, { requestCount: 2 }, { pendingOwnerId: B }, { confirmationForA: true },
      { automaticMutations: 1 }, { visibleATradeIds: [TRADE] }, { browserReceivedAt: 2 }]) {
      assert.throws(() => assertLateIdentity({ ...e, ...delta }, t, spec));
    }
    if (transition === 'expire_without_refresh') assert.throws(() => assertLateIdentity({ ...e, refreshRequests: 1 }, t, spec));
  });
}

const fixtureArgs = admin => ({ admin, disposable: true, userId: A, operationId: OP, tradeId: TRADE, stage: 'open_audit' });
test('fixture DDL scopes faults to user plus operation or trade, with a terminated block', () => {
  for (const stage of ['open_audit', 'open_receipt', 'close_audit']) {
    const ddl = rollbackDdl({ ...fixtureArgs(null), stage, name: NAME });
    assert.ok(ddl.install.includes(`NEW.user_id='${A}'`));
    assert.ok(ddl.install.includes(stage === 'close_audit' ? TRADE : OP));
    assert.match(ddl.install, /END;\s*\$fixture\$/);
    assert.doesNotMatch(ddl.install, /CASCADE|CREATE OR REPLACE|set_config|current_setting/);
  }
  for (const delta of [{ name: 'anything; DROP TABLE trades' }, { userId: "';select 1" }, { stage: 'all' }]) {
    assert.throws(() => rollbackDdl({ ...fixtureArgs(null), name: NAME, ...delta }));
  }
});
test('database guard rejects remote, inherited SSL, wrong DB or a caller transaction before any DDL', async () => {
  for (const delta of [{ host: 'db.example.invalid' }, { database: 'midas_auth_t1' }, { port: 5432 }, { ssl: true }]) {
    const m = modelAdmin(); Object.assign(m.admin.connectionParameters, delta);
    await assert.rejects(withRollbackFixture(fixtureArgs(m.admin), () => assert.fail('must not run')));
    assert.equal(m.calls.length, 0);
  }
  for (const options of [{ busy: true }, { server: { database: 'foreign' } }, { server: { host: '10.0.0.1' } }, { server: { recovery: true } }]) {
    const m = modelAdmin(options);
    await assert.rejects(withRollbackFixture(fixtureArgs(m.admin), () => assert.fail('must not run')));
    assert.equal(m.calls.length, 1); assert.equal(m.admin.connection.listenerCount('readyForQuery'), 0);
  }
  await assert.rejects(assertDisposableDatabase(modelAdmin().admin, false));
});
test('snapshots require an account and preserve complete receipts, audits and quota', async () => {
  const m = modelAdmin(); assert.deepEqual(await snapshotPaper(m.admin, A), before());
  m.state.snapshot.profile = null; await assert.rejects(snapshotPaper(m.admin, A), /Missing account/);
  const a = opened(), b = clone(a); b.intents[1].exchange_response.timestamp++;
  assert.throws(() => assertRollback(a, b));
});
for (const stage of ['open_audit', 'open_receipt', 'close_audit']) test(`fixture ${stage} commits before HTTP callback and restores after`, async () => {
  const m = modelAdmin();
  const result = await withRollbackFixture({ ...fixtureArgs(m.admin), stage }, async f => {
    assert.equal(f.committed, true); assert.equal(m.state.tx, null);
    assert.deepEqual(m.state.committed, { triggers: 1, functions: 1 }); return { status: 503 };
  });
  assert.equal(result.restored, true); assert.equal(result.value.status, 503);
  assert.deepEqual(m.state.committed, { triggers: 0, functions: 0 });
  assert.equal(m.state.tx, null);
});
test('callback failure always cleans up and cannot become a PASS', async () => {
  const m = modelAdmin();
  await assert.rejects(withRollbackFixture(fixtureArgs(m.admin), async () => { throw new Error('HTTP assertion failed'); }), /HTTP assertion failed/);
  assert.deepEqual(m.state.committed, { triggers: 0, functions: 0 });
});
test('partial ledger mutation is rejected even when the HTTP callback completes', async () => {
  const m = modelAdmin();
  await assert.rejects(withRollbackFixture(fixtureArgs(m.admin), async () => { m.state.snapshot.profile.daily_trades_used++; }), /restoration NOT PROVEN/);
  assert.deepEqual(m.state.committed, { triggers: 0, functions: 0 });
});
for (const failure of ['ddlFailure', 'lostCommit']) test(`${failure} reconciles catalog before cleanup and retains the failure`, async () => {
  const m = modelAdmin({ [failure]: true }); let called = 0;
  await assert.rejects(withRollbackFixture(fixtureArgs(m.admin), () => called++), failure === 'lostCommit' ? /Lost installation/ : /DDL rejected/);
  assert.equal(called, 0); assert.deepEqual(m.state.committed, { triggers: 0, functions: 0 });
});
test('failed cleanup is explicit, with both causes retained', async () => {
  const m = modelAdmin({ cleanupFailure: true });
  await assert.rejects(withRollbackFixture(fixtureArgs(m.admin), async () => { throw new Error('HTTP failed'); }), e => {
    assert.ok(e instanceof AggregateError); assert.equal(e.errors.length, 2);
    assert.match(e.errors[0].message, /HTTP failed/); assert.match(e.errors[1].message, /Cleanup rejected/); return true;
  });
  assert.deepEqual(m.state.committed, { triggers: 1, functions: 1 });
});

function recoveryContext(spec, overrides = {}) {
  const trace = [], t = { ...clone(target), mutation: spec.mutation }, admin = modelAdmin().admin;
  let snapshot = spec.mutation === 'open' ? before() : opened();
  admin.query = async sql => { assert.equal(sql, SNAPSHOT_SQL); return { rows: [{ snapshot: clone(snapshot) }] }; };
  const pm = {
    version: 1, retryAfterCapMs: 3000,
    async prepare() { trace.push('prepare'); return t; },
    async installFault() { trace.push('fault-on'); return async () => trace.push('fault-off'); },
    async submit() { trace.push('submit'); return { request: request(t) }; },
    async observe() {
      trace.push('observe');
      if (spec.stage === 'before_execution') return { response: { status: 409, body: { state: 'not_executed', operation_id: OP, audit_status: 'not_recorded', success: false } }, ui: { ...unknown(t), uncertainId: null } };
      snapshot = spec.mutation === 'open' ? opened() : closed();
      return { applicationStatus: spec.mutation === 'open' ? 201 : 200, injectedFault: spec.fault,
        transportOutcome: 'response_timeout', response: { status: spec.fault === 'malformed' ? 200 : Number(spec.fault), parseError: spec.fault === 'malformed' },
        retryAfterHeader: '2', receivedAtMs: 0, ui: { ...unknown(t), retryAfterMs: 2000, manualRetryNotBeforeMs: 2000 } };
    },
    async recover(_target, options) { trace.push('recover'); assert.equal(options.manual, true); assert.equal(options.sameIdentity, spec.stage === 'after_commit');
      assert.equal(options.quoteMode, spec.stage === 'before_execution' ? 'available' : 'outage');
      snapshot = spec.mutation === 'open' ? opened() : closed(); return recovered(t, spec.stage !== 'before_execution'); },
    async restore(token) { assert.equal(token, 'fixture-A'); trace.push('restore'); }, ...overrides,
  };
  return { context: { page: {}, row() {}, call() {}, backend: { admin }, fixtures: { pm } }, trace };
}
for (const spec of PAPER_CASES.filter(c => c.kind === 'recovery' && (!c.retryAfter || c.retryAfter === '2'))) {
  test(`adapter lifecycle ${spec.id}`, async () => {
    const { context, trace } = recoveryContext(spec); const result = await runPaperFaultCase(context, spec);
    assert.equal(result.id, spec.id); assert.deepEqual(trace, ['prepare', 'fault-on', 'submit', 'observe', 'fault-off', 'recover', 'restore']);
  });
}
test('a failed observation still removes fault and restores prepared fixture', async () => {
  const spec = PAPER_CASES[0], { context, trace } = recoveryContext(spec, { async observe() { throw new Error('bad observation'); } });
  await assert.rejects(runPaperFaultCase(context, spec), /bad observation/);
  assert.deepEqual(trace, ['prepare', 'fault-on', 'submit', 'fault-off', 'restore']);
});
test('Retry-After case cannot silently pass without a declared cap', async () => {
  const spec = caseOf('PM04_open_429_committed_recovery'), { context, trace } = recoveryContext(spec);
  delete context.fixtures.pm.retryAfterCapMs;
  await assert.rejects(runPaperFaultCase(context, spec), { code: 'PRECONDITION_NOT_READY' }); assert.deepEqual(trace, []);
});

test('capture the real first browser UUID instead of changing crypto.randomUUID', async () => {
  const spec = caseOf('PM04_open_timeout_committed_recovery'), model = recoveryContext(spec);
  const t = { ...clone(target), intent: { ...intent, operation_id: null } };
  model.context.fixtures.pm.prepare = async () => t;
  await runPaperFaultCase(model.context, spec); assert.equal(t.intent.operation_id, OP);
});
test('explicit refusal allows the current form contract to issue a fresh UUID', async () => {
  const spec = PAPER_CASES[0], { context } = recoveryContext(spec);
  const nextId = 'e0000000-0000-4000-8000-000000000005'; let state = before();
  context.backend.admin.query = async () => ({ rows: [{ snapshot: clone(state) }] });
  context.fixtures.pm.recover = async (_t, options) => {
    assert.equal(options.sameIdentity, false);
    state = opened(); state.trades[1].exchange_order_id = 'PAPER-' + nextId;
    const ledger = state.intents[1]; ledger.idempotency_key = nextId;
    ledger.exchange_response.operation_id = nextId; ledger.exchange_response.order_id = 'PAPER-' + nextId;
    state.audits[1].details.operation_id = nextId;
    const r = recovered(target, false); r.request.body.operation_id = nextId; r.response.body = clone(ledger.exchange_response); return r;
  };
  await runPaperFaultCase(context, spec);
});
for (const spec of PAPER_CASES.filter(c => ['date', 'overflow', 'invalid'].includes(c.retryAfter))) {
  test(`adapter ${spec.id} observes the actual header`, async () => {
    const { context } = recoveryContext(spec), original = context.fixtures.pm.observe;
    context.fixtures.pm.observe = async (...args) => {
      const observation = await original(...args);
      const now = Date.parse('2026-10-14T12:00:00Z');
      observation.receivedAtMs = now;
      observation.retryAfterHeader = spec.retryAfter === 'date' ? 'Wed, 14 Oct 2026 12:00:02 GMT'
        : spec.retryAfter === 'overflow' ? '9'.repeat(32) : '-1';
      observation.ui.retryAfterMs = spec.retryAfter === 'invalid' ? null : spec.retryAfter === 'overflow' ? 3000 : 2000;
      observation.ui.manualRetryNotBeforeMs = now + (observation.ui.retryAfterMs ?? 0); return observation;
    };
    await runPaperFaultCase(context, spec);
  });
}
function identityContext(spec, cancel = false) {
  const { context, trace } = recoveryContext(spec);
  const t = { ...clone(target), mutation: spec.mutation };
  let current = spec.mutation === 'open' ? before() : opened(), other = before();
  other.profile.id = B; other.settings.user_id = B;
  context.backend.admin.query = async (_sql, [owner]) => ({ rows: [{ snapshot: clone(owner === B ? other : current) }] });
  Object.assign(context.fixtures.pm, {
    async holdMutation() { trace.push('arm'); return { held: Promise.resolve({ status: spec.mutation === 'open' ? 201 : 200 }),
      async release() { trace.push('release-finally'); } }; },
    async submit() { trace.push('submit'); current = spec.mutation === 'open' ? opened() : closed(); return { request: request(t) }; },
    async transitionIdentity(transition, _t, options) { trace.push(transition); assert.equal(options.disableRefresh, true); return { transition }; },
    async releaseAndObserve() { trace.push('deliver'); const e = late(t, spec.transition);
      if (cancel) e.transport.outcome = 'CANCELLED_BEFORE_DELIVERY'; return e; },
    async recover(_t, options) { trace.push('recover-A'); assert.equal(options.reauthenticateAs, A); assert.equal(options.quoteMode, 'outage'); return recovered(t); },
  });
  return { context, trace };
}
for (const spec of PAPER_CASES.filter(c => c.kind === 'identity')) {
  test(`adapter lifecycle ${spec.id}`, async () => {
    const { context, trace } = identityContext(spec); await runPaperFaultCase(context, spec);
    assert.deepEqual(trace, ['prepare', 'arm', 'submit', spec.transition, 'deliver', 'release-finally', 'recover-A', 'restore']);
  });
}
test('cancelled late POST is not converted to success; hold and fixture still released', async () => {
  const spec = PAPER_CASES.find(c => c.kind === 'identity'), { context, trace } = identityContext(spec, true);
  await assert.rejects(runPaperFaultCase(context, spec), { code: 'PRECONDITION_NOT_READY' });
  assert.deepEqual(trace, ['prepare', 'arm', 'submit', spec.transition, 'deliver', 'release-finally', 'restore']);
});
for (const spec of PAPER_CASES.filter(c => c.kind === 'rollback')) {
  test(`HTTP callback wiring ${spec.id} and correlated fault`, async () => {
    const { context, trace } = recoveryContext(spec), m = modelAdmin(); context.backend.admin = m.admin;
    if (spec.mutation === 'close') m.state.snapshot = opened();
    context.fixtures.pm.disposableDatabase = true;
    context.call = async (path, options) => {
      assert.deepEqual(m.state.committed, { triggers: 1, functions: 1 }); assert.equal(m.state.tx, null);
      assert.equal(path, request({ ...target, mutation: spec.mutation }).path); assert.equal(options.method, 'POST');
      assert.deepEqual(JSON.parse(options.body), spec.mutation === 'open' ? intent : {});
      trace.push('HTTP-model'); return { status: 503, body: { state: 'reconciliation_required' } };
    };
    context.fixtures.pm.verifyInjection = async fixture => ({ name: fixture.name, sqlstate: 'P0001',
      message: 'T3_PM_INJECTED_ATOMIC_FAILURE', userId: A, targetId: spec.mutation === 'open' ? OP : TRADE, httpRequestCorrelated: true });
    const result = await runPaperFaultCase(context, spec);
    assert.equal(result.evidence.restored, true); assert.deepEqual(trace, ['prepare', 'HTTP-model', 'restore']);
    assert.deepEqual(m.state.committed, { triggers: 0, functions: 0 });
    // Same HTTP 503 without matching trigger evidence must fail.
    context.fixtures.pm.verifyInjection = async fixture => ({ name: fixture.name, sqlstate: '08006', message: 'unrelated outage' });
    await assert.rejects(runPaperFaultCase(context, spec));
    assert.deepEqual(m.state.committed, { triggers: 0, functions: 0 });
  });
}
