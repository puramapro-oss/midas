import { describe, expect, it, vi } from 'vitest';
import { CapitalOpeningLedgerCandidate, capitalOpeningFingerprint } from './capital-opening-ledger';
import type { CapitalOpeningRequest, CapitalOpeningServerPort, OpeningCommitBinding } from './capital-opening-ledger';

// INERT protocol fixtures only. Written, NOT RUN by the author. No real SQL,
// durability, authenticated producer, broker or commit-before-response proof.
const owner = '10000000-0000-0000-0000-000000000001';
const account = '20000000-0000-0000-0000-000000000001';
const reservation = '30000000-0000-0000-0000-000000000001';
const fence = '40000000-0000-0000-0000-000000000001';
const request: CapitalOpeningRequest = {
  version: 'opening-v1', ownerId: owner, accountId: account, environment: 'demo',
  currency: 'USD', currencyDigits: '2', decisionId: 'decision-0001', intentId: 'intent-0001',
  idempotencyKey: 'idempotency-0001', operation: 'openPosition', target: 'EUR/USD',
  orderFingerprint: 'a'.repeat(64), quantity: '0.01', netRisk: '60', snapshotRevision: '1', riskRevision: '1',
  policyRevision: 'policy-fixture-1', accountFence: fence, costEvidenceRef: 'fixture-costs-é',
};
function fixture(row: Record<string, unknown>) {
  const rpc = vi.fn(async () => ({ data: { transactionId: '42', ...row }, error: null }));
  const verifyCommittedResponse = vi.fn(async (binding: OpeningCommitBinding) => ({ ...binding, evidenceRef: 'inert-proof' }));
  const port: CapitalOpeningServerPort = { rpc, verifyCommittedResponse };
  return { ledger: new CapitalOpeningLedgerCandidate(port), port, rpc, verifyCommittedResponse };
}
function consumeRequest() {
  return { ownerId: owner, accountId: account, reservationId: reservation,
    fingerprint: capitalOpeningFingerprint(request), expectedRiskRevision: '2', accountFence: fence };
}

describe('opening canonical request (inert)', () => {
  it('ignores object insertion order, preserves UTF8 evidence and changes every binding', () => {
    const hash = capitalOpeningFingerprint(request);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    const reversed = Object.fromEntries(Object.entries(request).reverse()) as unknown as CapitalOpeningRequest;
    expect(capitalOpeningFingerprint(reversed)).toBe(hash);
    for (const delta of [{ ownerId: account }, { accountId: owner }, { environment: 'live' as const },
      { currency: 'EUR' }, { currencyDigits: '3' }, { decisionId: 'decision-0002' },
      { intentId: 'intent-0002' }, { idempotencyKey: 'idempotency-0002' },
      { operation: 'placeWorkingOrder' as const }, { target: 'GBP/USD' }, { quantity: '0.02' },
      { orderFingerprint: 'b'.repeat(64) }, { netRisk: '61' }, { snapshotRevision: '2' }, { riskRevision: '2' },
      { policyRevision: 'policy-fixture-2' }, { accountFence: owner }, { costEvidenceRef: 'fixture-costs-e' }]) {
      expect(capitalOpeningFingerprint({ ...request, ...delta })).not.toBe(hash);
    }
  });
  it.each(['0', '-1', '1.0', '01', '1e2', 'NaN', 'Infinity', '0.0000000000000000001', '']) (
    'rejects noncanonical or nonpositive net risk: %s', value => {
      expect(() => capitalOpeningFingerprint({ ...request, netRisk: value })).toThrow();
    });
  it('never supplies a currency, cost, identity or revision default', () => {
    for (const key of ['currency', 'costEvidenceRef', 'ownerId', 'accountId', 'riskRevision', 'accountFence'] as const) {
      expect(() => capitalOpeningFingerprint({ ...request, [key]: '' })).toThrow();
    }
    expect(() => capitalOpeningFingerprint({ ...request, extra: 'ignored?' } as CapitalOpeningRequest)).toThrow();
  });
});

describe('opening server protocol (inert)', () => {
  it('refuses without a server/commit boundary before any RPC', async () => {
    await expect(new CapitalOpeningLedgerCandidate(null).reserveCapitalOpening(request))
      .rejects.toThrow('OPENING_AUTHENTICATED_SERVER_PORT_REQUIRED');
  });
  it('binds reserve request and exposes no transport authority', async () => {
    const f = fixture({ created: true, reservationId: reservation, fingerprint: capitalOpeningFingerprint(request),
      riskRevision: '2', state: 'reserved' });
    const result = await f.ledger.reserveCapitalOpening(request);
    expect(f.rpc).toHaveBeenCalledExactlyOnceWith('reserve_capital_opening', {
      p_owner: owner, p_account: account, p_request: request, p_fingerprint: capitalOpeningFingerprint(request),
    });
    expect(result).toMatchObject({ created: true, qualificationOnly: true, transportAllowed: false, financialAuthority: false });
    expect(f.verifyCommittedResponse).toHaveBeenCalledExactlyOnceWith({
      rpc: 'reserve_capital_opening', ownerId: owner, accountId: account, transactionId: '42',
    });
  });
  it('keeps a reservation replay distinct from a dispatch winner', async () => {
    const f = fixture({ created: false, reservationId: reservation, fingerprint: capitalOpeningFingerprint(request),
      riskRevision: '2', state: 'unknown' });
    expect(await f.ledger.reserveCapitalOpening(request)).toMatchObject({ created: false, transportAllowed: false });
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });
  it('records a candidate CAS observation only, never a provider permit', async () => {
    const f = fixture({ winner: true, reservationId: reservation, fingerprint: capitalOpeningFingerprint(request),
      state: 'unknown', dispatchFence: fence });
    expect(await f.ledger.consumeCapitalOpening(consumeRequest())).toEqual({
      candidateWinner: true, reservationId: reservation, fingerprint: capitalOpeningFingerprint(request),
      dispatchFence: fence, qualificationOnly: true, transportAllowed: false, financialAuthority: false,
    });
    expect(f.rpc).toHaveBeenCalledExactlyOnceWith('consume_capital_opening', {
      p_owner: owner, p_account: account, p_reservation: reservation, p_fingerprint: capitalOpeningFingerprint(request),
      p_expected_revision: '2', p_account_fence: fence,
    });
  });
  it('never turns an existing consumption into another candidate winner', async () => {
    const f = fixture({ winner: false, reservationId: reservation, fingerprint: capitalOpeningFingerprint(request), state: 'unknown' });
    expect(await f.ledger.consumeCapitalOpening(consumeRequest())).toMatchObject({ candidateWinner: false, dispatchFence: null });
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });
  it.each(['fingerprint', 'reservation', 'state', 'fence', 'winner'])('rejects malformed CAS response: %s', async fault => {
    const f = fixture({ winner: fault === 'winner' ? 'true' : true,
      reservationId: fault === 'reservation' ? account : reservation,
      fingerprint: fault === 'fingerprint' ? '0'.repeat(64) : capitalOpeningFingerprint(request),
      state: fault === 'state' ? 'reserved' : 'unknown', dispatchFence: fault === 'fence' ? '' : fence });
    await expect(f.ledger.consumeCapitalOpening(consumeRequest())).rejects.toThrow('OPENING_CONSUMPTION_RESPONSE_INVALID');
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });
  it.each(['missing', 'transaction', 'owner', 'account', 'rpc', 'evidence'])('rejects unbound commit evidence: %s', async fault => {
    const f = fixture({ winner: true, reservationId: reservation, fingerprint: capitalOpeningFingerprint(request),
      state: 'unknown', dispatchFence: fence });
    f.port.verifyCommittedResponse = async binding => fault === 'missing' ? null : {
      ...binding, transactionId: fault === 'transaction' ? '43' : binding.transactionId,
      ownerId: fault === 'owner' ? account : owner, accountId: fault === 'account' ? owner : account,
      rpc: fault === 'rpc' ? 'reconcile_capital_opening' : binding.rpc,
      evidenceRef: fault === 'evidence' ? '' : 'inert-proof',
    };
    await expect(f.ledger.consumeCapitalOpening(consumeRequest())).rejects.toThrow('OPENING_COMMIT_UNPROVEN');
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });
  it('does not retry RPC after response loss or mutate any broker state', async () => {
    const f = fixture({});
    f.port.rpc = vi.fn(async () => { throw new Error('FIXTURE_RESPONSE_LOST_AFTER_COMMIT'); });
    await expect(f.ledger.consumeCapitalOpening(consumeRequest())).rejects.toThrow();
    expect(f.port.rpc).toHaveBeenCalledTimes(1);
    expect(f.verifyCommittedResponse).not.toHaveBeenCalled();
  });
  it('rejects RPC error and missing transaction even with winner=true', async () => {
    const f = fixture({ winner: true, transactionId: null });
    await expect(f.ledger.consumeCapitalOpening(consumeRequest())).rejects.toThrow('OPENING_COMMIT_UNPROVEN');
    f.port.rpc = vi.fn(async () => ({ data: { winner: true }, error: { code: '08006' } }));
    await expect(f.ledger.consumeCapitalOpening(consumeRequest())).rejects.toThrow('OPENING_RPC_OUTCOME_UNKNOWN');
  });
  it('passes only an authenticated event reference to reconciliation, no client fill quantities', async () => {
    const f = fixture({ applied: true, outcome: 'applied' });
    expect(await f.ledger.reconcileCapitalOpening(owner, account, 'fill-event-1')).toMatchObject({ applied: true, transportAllowed: false });
    expect(f.rpc).toHaveBeenCalledExactlyOnceWith('reconcile_capital_opening', {
      p_owner: owner, p_account: account, p_event_id: 'fill-event-1',
    });
  });
  it('rejects contradictory reconciliation acknowledgements', async () => {
    const f = fixture({ applied: true, outcome: 'held' });
    await expect(f.ledger.reconcileCapitalOpening(owner, account, 'fill-event-1'))
      .rejects.toThrow('OPENING_FILL_RESPONSE_INVALID');
  });
});
