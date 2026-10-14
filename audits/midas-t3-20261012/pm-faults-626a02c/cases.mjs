import assert from 'node:assert/strict';
import { snapshotPaper, assertRollback, withRollbackFixture, assertRefusal, assertOpenOnce, assertCloseOnce } from './rollback-fixture.mjs';
export { assertRefusal, assertOpenOnce, assertCloseOnce } from './rollback-fixture.mjs';

export const SOURCE_COMMIT = '998299f5281983dd3bdddce44a983eabb6bbf4c1';
export const LOT_ID = 'T3-PM-626';
export const CONTRACT_VERSION = 1;
export class PreconditionNotReady extends Error {
  constructor(reason) { super(`PRECONDITION_NOT_READY: ${reason}`); this.code = 'PRECONDITION_NOT_READY'; }
}

// These extend, rather than repeat, T8's isolated downstream-error cases:
// every PM04 fault must also recover positively with the same durable identity.
export const PAPER_CASES = Object.freeze([
  ...['stale_quote', 'malformed_quote', 'missing_crash_history'].map(fault => ({
    id: `PM04_open_${fault}_recovery`, kind: 'recovery', mutation: 'open', fault, stage: 'before_execution',
  })),
  ...['open', 'close'].flatMap(mutation => ['401', '403', '429', '500', 'timeout', 'malformed'].map(fault => ({
    id: `PM04_${mutation}_${fault}_committed_recovery`, kind: 'recovery', mutation, fault, stage: 'after_commit',
    ...(fault === '429' ? { retryAfter: '2' } : {}),
  }))),
  ...['date', 'overflow', 'invalid'].map(format => ({
    id: `PM04_open_429_retry_after_${format}`, kind: 'recovery', mutation: 'open', fault: '429', stage: 'after_commit', retryAfter: format,
  })),
  ...['open', 'close'].flatMap(mutation => ['switch_to_b', 'expire_without_refresh'].map(transition => ({
    id: `PM05_${mutation}_${transition}_late_post`, kind: 'identity', mutation, transition, stage: 'after_commit',
  }))),
  ...['open_audit', 'open_receipt', 'close_audit'].map(stage => ({
    id: `SEC_P4_http_${stage}_rollback`, kind: 'rollback', mutation: stage === 'close_audit' ? 'close' : 'open', stage,
  })),
].map(Object.freeze));

export function requireCaseContext(context, spec) {
  if (!PAPER_CASES.includes(spec)) throw new PreconditionNotReady('unknown case; use the exported immutable catalog');
  const pm = context?.fixtures?.pm;
  const required = ['prepare', 'submit', 'observe', 'restore'];
  if (spec.kind === 'recovery') required.push('installFault', 'recover');
  if (spec.kind === 'identity') required.push('holdMutation', 'transitionIdentity', 'releaseAndObserve', 'recover');
  if (spec.kind === 'rollback') required.push('verifyInjection');
  if (pm?.version !== CONTRACT_VERSION || required.some(key => typeof pm[key] !== 'function') ||
      typeof context?.backend?.admin?.query !== 'function' || typeof context?.call !== 'function' || !context?.page || !context?.row) {
    throw new PreconditionNotReady(`fixtures.pm v1 with ${required.join(', ')} and the existing Auth context required`);
  }
  if (spec.retryAfter && (!Number.isSafeInteger(pm.retryAfterCapMs) || pm.retryAfterCapMs < 1)) {
    throw new PreconditionNotReady('T1 must declare the UI Retry-After time bound; this lot does not invent a business limit');
  }
  return pm;
}

// Test oracle only. This is not a production scheduling/retry implementation.
export function retryAfterOracle(header, receivedAtMs, capMs) {
  assert.ok(Number.isSafeInteger(receivedAtMs) && Number.isSafeInteger(capMs) && capMs > 0);
  if (typeof header !== 'string') return null;
  const value = header.trim();
  let ms;
  if (/^\d+$/.test(value)) {
    const seconds = BigInt(value);
    return seconds > BigInt(Math.floor(capMs / 1000)) ? capMs : Number(seconds) * 1000;
  }
  // Only HTTP IMF-fixdate, never Date.parse's permissive numeric/relative forms.
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) return null;
  const date = Date.parse(value);
  if (!Number.isFinite(date) || new Date(date).toUTCString() !== value) return null;
  ms = Math.max(0, date - receivedAtMs);
  return Math.min(ms, capMs);
}

export function assertUnknownUi(ui, target) {
  assert.equal(ui?.confirmation, false, 'No success on an unconfirmed response');
  assert.equal(ui.uncertainId, target.mutation === 'open' ? target.intent.operation_id : target.tradeId);
  assert.equal(ui.manualRecoveryAvailable, true);
  assert.equal(ui.automaticMutations, 0, 'No automatic reissue of a mutation');
  assert.ok(['previous_verified', 'unavailable'].includes(ui.portfolioState));
  if (ui.portfolioState === 'unavailable') assert.equal(ui.displayedTotal, null, 'Unavailable is not zero');
  else assert.equal(ui.displayedTotal, target.beforeTotal, 'Only the prior verified portfolio may remain visible');
}

export function assertSameMutation(first, retry, target) {
  assert.equal(first.method, 'POST'); assert.equal(retry.method, 'POST');
  assert.equal(first.userId, target.userId); assert.equal(retry.userId, target.userId);
  assert.equal(first.path, retry.path); assert.deepEqual(retry.body, first.body, 'Never regenerate an operation after an unknown result');
  assert.equal(first.path, target.mutation === 'open' ? '/api/paper/trades' : `/api/paper/trades/${target.tradeId}/close`);
  if (target.mutation === 'open') assert.deepEqual(first.body, target.intent);
}

export function assertRecoveredReceipt(recovered, snapshot, target, replayed) {
  assert.equal(recovered.ui.confirmation, true);
  assert.equal(recovered.ui.currentUserId, target.userId);
  const body = recovered.response.body;
  assert.equal(body.is_paper, true);
  if (target.mutation === 'open') {
    const ledger = snapshot.intents.find(i => i.idempotency_key === target.intent.operation_id);
    assert.ok(ledger);
    const { replayed: actualReplay, ...receipt } = body;
    assert.equal(actualReplay ?? false, replayed);
    assert.deepEqual(receipt, ledger.exchange_response, 'The actual HTTP receipt must equal the committed receipt');
  } else {
    assert.equal(body.price_basis, 'public_observation_simulation');
    assert.equal(body.replayed, replayed);
    assert.deepEqual(body.trade, snapshot.trades.find(t => t.id === target.tradeId));
    assert.equal(body.trade?.user_id, target.userId);
    assert.equal(body.trade?.status, 'closed');
    assert.deepEqual(body.actions, [], 'A replay emits no second close action');
  }
}

export function assertLateIdentity(evidence, target, spec) {
  const e = evidence;
  if (e?.transport?.outcome !== 'DELIVERED_AFTER_RELEASE' || e.browserReceived !== true) {
    throw new PreconditionNotReady('POST was cancelled/held, not actually delivered to the browser after the identity transition');
  }
  assert.equal(e.transport.method, 'POST');
  assert.equal(e.transport.path, target.mutation === 'open' ? '/api/paper/trades' : `/api/paper/trades/${target.tradeId}/close`);
  for (const key of ['committedAt', 'identityChangedAt', 'deliveredAt', 'browserReceivedAt']) assert.ok(Number.isFinite(e[key]), key);
  assert.ok(e.committedAt <= e.identityChangedAt && e.deliveredAt > e.identityChangedAt && e.browserReceivedAt >= e.deliveredAt);
  assert.equal(e.responseStatus, target.mutation === 'open' ? 201 : 200, 'Must hold a genuine committed success');
  assert.equal(e.requestUserId, target.userId); assert.equal(e.requestCount, 1);
  assert.equal(e.automaticMutations, 0); assert.equal(e.confirmationForA, false);
  assert.equal(e.visibleATradeIds.length, 0);
  assert.equal(e.currentUserId, spec.transition === 'switch_to_b' ? target.otherUserId : null);
  assert.equal(e.pendingOwnerId, target.userId, 'Uncertainty must remain bound to A');
  assert.equal(e.pendingId, target.mutation === 'open' ? target.intent.operation_id : target.tradeId);
  if (spec.transition === 'expire_without_refresh') {
    assert.equal(e.refreshRequests, 0, 'No refresh call may rescue the expiry fixture');
    assert.equal(e.authenticatedProbeStatus, 401); assert.equal(e.authExpired, true);
  }
}

function assertTarget(target, spec) {
  assert.equal(target.mutation, spec.mutation); assert.notEqual(target.userId, target.otherUserId);
  assert.equal(typeof target.restoreToken, 'string');
  const { operation_id: operationId, ...input } = target.intent;
  // The real form creates its UUID on the first click. Capture that request;
  // do not patch crypto.randomUUID or inject a user_id into the request.
  if (operationId !== null || spec.kind === 'rollback' || spec.mutation === 'close') assertUuid(operationId);
  assert.deepEqual(input, { pair: 'BTC/USDT', side: 'buy', quoteAmount: 100.05, stopLossPct: 2, takeProfitPct: 4 });
  assert.ok(Number.isFinite(target.beforeTotal) && target.beforeTotal >= 0);
}

function assertUuid(id) {
  assert.match(id ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
}

function bindFirstRequest(target, first) {
  assert.equal(first.request.userId, target.userId);
  if (target.mutation === 'open') {
    assertUuid(first.request.body.operation_id);
    if (target.intent.operation_id === null) target.intent = { ...target.intent, operation_id: first.request.body.operation_id };
  }
  assertSameMutation(first.request, first.request, target);
}

async function recoveryCase(context, pm, spec, target, before) {
  const undoFault = await pm.installFault(spec, target);
  assert.equal(typeof undoFault, 'function', 'Fixture restoration is mandatory');
  let first, observation, afterFault;
  try {
    first = await pm.submit(target);
    bindFirstRequest(target, first);
    observation = await pm.observe(first, { spec, phase: 'fault' });
    afterFault = await snapshotPaper(context.backend.admin, target.userId);
    if (spec.stage === 'before_execution') {
      assert.equal(observation.response.status, 409);
      assert.equal(observation.response.body.state, 'not_executed');
      assert.equal(observation.response.body.operation_id, target.intent.operation_id);
      assert.equal(observation.response.body.audit_status, 'not_recorded');
      assert.equal(observation.response.body.success, false);
      assert.equal(observation.ui.confirmation, false); assert.equal(observation.ui.manualRecoveryAvailable, true);
      assert.equal(observation.ui.automaticMutations, 0);
      assert.equal(observation.ui.uncertainId, null, 'An explicit refusal is not an unknown result');
      assertRefusal(before, afterFault);
    } else {
      assert.equal(observation.applicationStatus, spec.mutation === 'open' ? 201 : 200);
      assert.equal(observation.injectedFault, spec.fault);
      if (/^\d+$/.test(spec.fault)) assert.equal(observation.response.status, Number(spec.fault));
      else if (spec.fault === 'timeout') assert.equal(observation.transportOutcome, 'response_timeout');
      else { assert.equal(observation.response.status, 200); assert.equal(observation.response.parseError, true); }
      assertUnknownUi(observation.ui, target);
      if (spec.mutation === 'open') assertOpenOnce(before, afterFault, target.intent);
      else assertCloseOnce(before, afterFault, target.tradeId);
    }
    if (spec.retryAfter) {
      const expected = retryAfterOracle(observation.retryAfterHeader, observation.receivedAtMs, pm.retryAfterCapMs);
      if (spec.retryAfter === '2') assert.equal(observation.retryAfterHeader, '2');
      if (spec.retryAfter === 'date') assert.ok(expected !== null && expected > 0);
      if (spec.retryAfter === 'overflow') {
        assert.match(observation.retryAfterHeader, /^\d{30,}$/);
        assert.equal(expected, pm.retryAfterCapMs);
      }
      if (spec.retryAfter === 'invalid') { assert.equal(observation.retryAfterHeader, '-1'); assert.equal(expected, null); }
      assert.equal(observation.ui.retryAfterMs, expected);
      assert.equal(observation.ui.automaticMutations, 0);
      if (expected !== null) {
        assert.ok(Number.isSafeInteger(observation.ui.manualRetryNotBeforeMs));
        assert.ok(observation.ui.manualRetryNotBeforeMs >= observation.receivedAtMs + expected);
      }
    }
  } finally { await undoFault(); }
  // For after-COMMIT cases recovery must succeed with public quotes UNAVAILABLE:
  // a receipt/closed-position lookup is authoritative, never a newly priced trade.
  const isReplay = spec.stage === 'after_commit';
  const recovered = await pm.recover(target, { quoteMode: isReplay ? 'outage' : 'available', sameIdentity: isReplay, manual: true });
  let recoveryTarget = target;
  if (isReplay) assertSameMutation(first.request, recovered.request, target);
  else {
    // A verified refusal explicitly releases the form's UUID in the current
    // contract. A fresh UUID is allowed here, never after an unknown commit.
    assertUuid(recovered.request.body.operation_id);
    recoveryTarget = { ...target, intent: { ...target.intent, operation_id: recovered.request.body.operation_id } };
    assertSameMutation(recovered.request, recovered.request, recoveryTarget);
  }
  assert.equal(recovered.response.status, spec.stage === 'before_execution' ? 201 : 200);
  const after = await snapshotPaper(context.backend.admin, target.userId);
  if (spec.stage === 'after_commit') {
    assert.equal(recovered.response.body.replayed, true); assertRollback(afterFault, after);
  } else assertOpenOnce(afterFault, after, recoveryTarget.intent);
  assertRecoveredReceipt(recovered, after, recoveryTarget, isReplay);
  return { first: observation, recovery: recovered, before, afterFault, after };
}

async function identityCase(context, pm, spec, target, before) {
  const otherBefore = await snapshotPaper(context.backend.admin, target.otherUserId);
  const hold = await pm.holdMutation(spec, target); // Arm before pressing the real UI button.
  assert.equal(typeof hold.release, 'function');
  let first, evidence, committed;
  try {
    first = await pm.submit(target);
    bindFirstRequest(target, first);
    const held = await hold.held;
    assert.equal(held.status, spec.mutation === 'open' ? 201 : 200);
    committed = await snapshotPaper(context.backend.admin, target.userId);
    if (spec.mutation === 'open') assertOpenOnce(before, committed, target.intent);
    else assertCloseOnce(before, committed, target.tradeId);
    const transition = await pm.transitionIdentity(spec.transition, target, { disableRefresh: true });
    evidence = await pm.releaseAndObserve(hold, transition, target);
    assertLateIdentity(evidence, target, spec);
    assertRollback(committed, await snapshotPaper(context.backend.admin, target.userId));
    assertRollback(otherBefore, await snapshotPaper(context.backend.admin, target.otherUserId));
  } finally { await hold.release(); }
  const recovered = await pm.recover(target, { reauthenticateAs: target.userId, quoteMode: 'outage', sameIdentity: true, manual: true });
  assertSameMutation(first.request, recovered.request, target);
  assert.equal(recovered.response.status, 200); assert.equal(recovered.response.body.replayed, true);
  assertRecoveredReceipt(recovered, committed, target, true);
  assertRollback(committed, await snapshotPaper(context.backend.admin, target.userId));
  assertRollback(otherBefore, await snapshotPaper(context.backend.admin, target.otherUserId));
  return { evidence, recovery: recovered, before, committed, otherBefore };
}

async function rollbackCase(context, pm, spec, target) {
  return withRollbackFixture({ admin: context.backend.admin, disposable: pm.disposableDatabase, expectedDatabase: pm.expectedDatabase,
    userId: target.userId, operationId: target.intent.operation_id, tradeId: target.tradeId, stage: spec.stage }, async fixture => {
    // Real route through Auth; no mock POST, injected user_id or direct RPC here.
    const path = spec.mutation === 'open' ? '/api/paper/trades' : `/api/paper/trades/${target.tradeId}/close`;
    const response = await context.call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(spec.mutation === 'open' ? target.intent : {}) });
    assert.equal(response.status, 503); assert.equal(response.body.state, 'reconciliation_required');
    // 503 alone might be an unrelated outage. Correlate the server-side P0001
    // from this trigger/operation; never demand that private DB text reach HTTP.
    const hit = await pm.verifyInjection(fixture, target);
    assert.equal(hit.name, fixture.name); assert.equal(hit.sqlstate, 'P0001');
    assert.equal(hit.message, 'T3_PM_INJECTED_ATOMIC_FAILURE'); assert.equal(hit.userId, target.userId);
    assert.equal(hit.targetId, spec.mutation === 'open' ? target.intent.operation_id : target.tradeId);
    assert.equal(hit.httpRequestCorrelated, true);
    return { response, injection: hit };
  });
}

/** Importable by criticalJourneys; missing capabilities fail before any fixture.
 * See README for the small T1 adapter interface. No new harness is started here.
 */
export async function runPaperFaultCase(context, spec) {
  const pm = requireCaseContext(context, spec);
  const target = await pm.prepare(spec);
  try {
    assertTarget(target, spec);
    const before = await snapshotPaper(context.backend.admin, target.userId);
    const evidence = spec.kind === 'rollback' ? await rollbackCase(context, pm, spec, target)
      : spec.kind === 'identity' ? await identityCase(context, pm, spec, target, before)
        : await recoveryCase(context, pm, spec, target, before);
    return { id: spec.id, sourceCommit: SOURCE_COMMIT, evidence };
  } finally { await pm.restore(target.restoreToken); }
}
