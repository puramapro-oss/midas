import { describe, expect, it } from 'vitest';
import { qualifyCapitalInertAdmission, type CapitalQualificationInput } from './capital-admission';
import {
  CapitalOpeningLedgerCandidate, capitalOpeningFingerprint,
  type CapitalOpeningRequest, type CapitalOpeningServerPort,
} from './capital-opening-ledger';
import {
  capitalAcknowledgement, capitalConfirmation, capitalOrderRequest, capitalRequestFingerprint,
  createCapitalInertTransport, type CapitalOperation, type CapitalRequest,
} from './capital-transport';

/** Inert fixtures only. No broker host, credential, or historical fee series. */
const OWNER = '10000000-0000-4000-8000-000000000001';
const ACCOUNT = '20000000-0000-4000-8000-000000000001';
const RESERVATION = '30000000-0000-4000-8000-000000000001';
const FENCE = '40000000-0000-4000-8000-000000000001';
const NOW = 1_700_000_000_000;
const EPIC = 'EURUSD';
const REFERENCE = 'deal-ref-1';

const operation: CapitalOperation = {
  kind: 'openPosition', epic: EPIC, size: 0.01,
  protection: {
    direction: 'BUY', referencePrice: 1.1, stopMode: 'standard', hedging: false,
    stop: { by: 'distance', value: 0.01 },
  },
};

const orderFingerprint = capitalRequestFingerprint(capitalOrderRequest(operation, NOW));
const opening: CapitalOpeningRequest = {
  version: 'opening-v1', ownerId: OWNER, accountId: ACCOUNT, environment: 'demo',
  currency: 'USD', currencyDigits: '2', decisionId: 'decision-0001', intentId: 'intent-0001',
  idempotencyKey: 'idempotency-0001', operation: 'openPosition', target: EPIC,
  orderFingerprint, quantity: '0.01', netRisk: '60', snapshotRevision: '1', riskRevision: '1',
  policyRevision: 'policy-fixture-1', accountFence: FENCE, costEvidenceRef: 'fixture-costs-unpriced',
};
const reservation = {
  ownerId: OWNER, accountId: ACCOUNT, reservationId: RESERVATION,
  fingerprint: capitalOpeningFingerprint(opening), expectedRiskRevision: '2', accountFence: FENCE,
};
const expected = { reference: REFERENCE, epic: EPIC, direction: 'BUY' as const, size: 0.01 };

function money(minor: number) {
  return { minor, unit: 'minor-account-currency' as const, currency: 'USD', currencyDigits: 2, contractRef: 'fixture-contract' };
}

function admission(ask: number, loss = 100): CapitalQualificationInput {
  const identity = {
    provider: 'capital' as const, ownerId: OWNER, accountId: ACCOUNT, environment: 'demo' as const,
    currency: 'USD', currencyDigits: 2, verified: true as const, evidenceRef: 'evidence-1', observedAt: NOW - 1_000,
  };
  return {
    identity, expectedIdentity: identity,
    policy: {
      provider: 'capital', version: 'policy-1', maxAgeMs: 60_000, maxSpreadBps: 8,
      maxNotional: money(5_000), maxLoss: money(1_000), remainingDailyLoss: money(1_000),
      minimumFreeMargin: money(100),
    },
    permit: {
      state: 'persisted', provider: 'capital', accountId: ACCOUNT, ownerId: OWNER, environment: 'demo',
      intentId: 'intent-0001', ledgerRef: 'ledger-ref-1', fencingToken: 'fence-token-1',
      expiresAt: NOW + 60_000, uncertain: false, committed: true, winner: true,
      operation: 'openPosition', target: EPIC, idempotencyKey: 'idempotency-0001',
      requestFingerprint: orderFingerprint,
    },
    now: NOW, observedAt: NOW - 1_000, bid: 1.1, ask, operation: 'openPosition',
    idempotencyKey: 'idempotency-0001', requestFingerprint: orderFingerprint,
    tradingAllowed: true, investorMode: false, intentId: 'intent-0001', epic: EPIC,
    size: 0.01, minSize: 0.01, maxSize: 1, sizeStep: 0.01,
    notional: money(1_000), stressedLoss: money(loss), freeMargin: money(5_000), requiredMargin: money(1_000),
  };
}

function book(winner = true) {
  let bound: string | null = null;
  let sequence = 41;
  const calls: string[] = [];
  const port: CapitalOpeningServerPort = {
    async rpc(name, args) {
      calls.push(name);
      const transactionId = String(++sequence);
      if (name === 'consume_capital_opening') {
        return { error: null, data: {
          transactionId, winner, reservationId: RESERVATION, fingerprint: args.p_fingerprint,
          state: 'unknown', ...(winner ? { dispatchFence: FENCE } : {}),
        } };
      }
      if (name === 'bind_capital_broker_reference') {
        bound = String(args.p_reference);
        return { error: null, data: { transactionId, reservationId: RESERVATION, fingerprint: args.p_fingerprint, reference: bound } };
      }
      if (name === 'read_capital_broker_reference') {
        return { error: null, data: { transactionId, reservationId: RESERVATION, fingerprint: args.p_fingerprint, reference: bound } };
      }
      throw new Error(`unexpected ${name}`);
    },
    async verifyCommittedResponse(binding) {
      return { ...binding, evidenceRef: 'inert-proof' };
    },
  };
  return { ledger: new CapitalOpeningLedgerCandidate(port), calls, bound: () => bound };
}

type Reply = (request: Readonly<CapitalRequest>) => Promise<Readonly<{ status: number; body: unknown }>>;

function transport(ledger: CapitalOpeningLedgerCandidate, respond: Reply, plans: unknown[] = []) {
  return createCapitalInertTransport(plan => { plans.push(plan); }, {
    qualificationOnly: true, ledger, respond,
  });
}

describe('inert Capital recovery', () => {
  it('keeps timeouts, mismatches and rejected confirms non-financial', () => {
    expect(capitalAcknowledgement(0, { dealReference: REFERENCE })).toEqual({ state: 'unknown' });
    expect(capitalAcknowledgement(503, {})).toEqual({ state: 'unknown' });
    expect(capitalAcknowledgement(200, { dealReference: REFERENCE })).toEqual({ state: 'submitted', reference: REFERENCE });
    expect(capitalConfirmation(200, {
      dealReference: REFERENCE, epic: EPIC, direction: 'BUY', size: 0.01,
      dealStatus: 'REJECTED', status: 'REJECTED', affectedDeals: [],
    }, expected)).toEqual({ state: 'rejected_without_affected_deals', reference: REFERENCE });
    expect(capitalConfirmation(200, {
      dealReference: REFERENCE, epic: EPIC, direction: 'BUY', size: 0.01,
      dealStatus: 'REJECTED', status: 'REJECTED', affectedDeals: [{ dealId: 'deal-1' }],
    }, expected)).toEqual({ state: 'unknown' });
    const accepted = capitalConfirmation(200, {
      dealReference: REFERENCE, epic: EPIC, direction: 'BUY', size: 0.01,
      dealStatus: 'ACCEPTED', status: 'OPEN', dealId: 'deal-1', affectedDeals: [{ dealId: 'deal-1' }],
      commission: 1.23, fees: 9,
    }, expected);
    expect(accepted).toEqual({ state: 'verify_exposure', reference: REFERENCE, dealId: 'deal-1', affectedDealId: 'deal-1' });
    expect('commission' in accepted).toBe(false);
    expect('fees' in accepted).toBe(false);
  });

  it('fails closed on spread and loss without a Capital.com fee series', () => {
    const admitted = qualifyCapitalInertAdmission(admission(1.1004));
    expect(admitted.financialAuthority).toBe(false);
    expect(admitted.qualificationOnly).toBe(true);
    expect('fee' in admitted || 'spread' in admitted).toBe(false);
    expect(() => qualifyCapitalInertAdmission(admission(1.11))).toThrow(/CAPITAL_SPREAD_INVALID/);
    expect(() => qualifyCapitalInertAdmission(admission(1.1004, 2_000))).toThrow(/CAPITAL_RISK_LIMIT_EXCEEDED/);
  });

  it('does not turn a disconnect or duplicate consume into a second order', async () => {
    const disconnected = book();
    const dropped: CapitalRequest[] = [];
    const lost = await transport(disconnected.ledger, async request => {
      dropped.push(request);
      throw new Error('ECONNRESET');
    }).submit(operation, { opening, reservation });
    expect(lost).toEqual({ state: 'unknown', financialAuthority: false });
    expect(dropped).toHaveLength(1);
    expect(disconnected.calls).toEqual(['consume_capital_opening']);
    expect(disconnected.bound()).toBeNull();

    const duplicate = book(false);
    let posts = 0;
    const replay = await transport(duplicate.ledger, async () => {
      posts += 1;
      return { status: 200, body: { dealReference: REFERENCE } };
    }).submit(operation, { opening, reservation });
    expect(replay).toEqual({ state: 'unknown', financialAuthority: false });
    expect(posts).toBe(0);
    expect(duplicate.calls).toEqual(['consume_capital_opening']);
  });

  it('replays confirmation as a read and keeps one rejected outcome', async () => {
    const rejectedBook = book();
    const rejectedCalls: string[] = [];
    const rejectedTransport = transport(rejectedBook.ledger, async request => {
      rejectedCalls.push(request.method);
      if (request.method === 'POST') return { status: 503, body: {} };
      throw new Error('confirm must not run after an unacked submit');
    });
    expect(await rejectedTransport.submit(operation, { opening, reservation })).toEqual({
      state: 'unknown', financialAuthority: false,
    });
    expect(rejectedCalls).toEqual(['POST']);
    expect(rejectedBook.bound()).toBeNull();

    const live = book();
    const methods: string[] = [];
    const inert = transport(live.ledger, async request => {
      methods.push(`${request.method} ${request.path}`);
      if (request.method === 'POST') return { status: 200, body: { dealReference: REFERENCE } };
      if (methods.length === 2) throw new Error('ECONNRESET');
      return { status: 200, body: {
        dealReference: REFERENCE, epic: EPIC, direction: 'BUY', size: 0.01,
        dealStatus: 'REJECTED', status: 'REJECTED', affectedDeals: [], commission: 4,
      } };
    });
    const submitted = await inert.submit(operation, { opening, reservation });
    expect(submitted.state).toBe('submitted');
    expect(submitted.financialAuthority).toBe(false);
    expect(live.bound()).toBe(REFERENCE);
    expect(await inert.reconcile(operation, { opening, reservation })).toEqual({ state: 'unknown' });
    expect(await inert.reconcile(operation, { opening, reservation })).toEqual({
      state: 'rejected_without_affected_deals', reference: REFERENCE,
    });
    expect(methods).toEqual(['POST /positions', 'GET /confirms/deal-ref-1', 'GET /confirms/deal-ref-1']);
    expect(live.calls.filter(name => name === 'consume_capital_opening')).toHaveLength(1);
    expect(live.calls.filter(name => name === 'bind_capital_broker_reference')).toHaveLength(1);
    expect(methods.filter(method => method.startsWith('POST'))).toHaveLength(1);
  });

  it('previews without dispatch and refuses an unwired submit', async () => {
    const plans: Array<{ financialAuthority: boolean; state: string }> = [];
    const preview = createCapitalInertTransport(plan => { plans.push(plan); });
    const plan = preview.preview(operation, admission(1.1004));
    expect(plan.financialAuthority).toBe(false);
    expect(plan.state).toBe('inert');
    expect(plans).toHaveLength(1);
    expect(() => preview.preview(operation, admission(1.11))).toThrow(/CAPITAL_SPREAD_INVALID/);
    expect(plans).toHaveLength(1);
    await expect(preview.submit(operation, { opening, reservation })).rejects.toThrow(/CAPITAL_INERT_EXECUTION_REQUIRED/);
  });
});
