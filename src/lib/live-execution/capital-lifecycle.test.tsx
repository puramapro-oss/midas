import { describe, expect, it } from 'vitest';
import { CapitalOpeningLedgerCandidate, type CapitalOpeningServerPort } from './capital-opening-ledger';
import { classifyCapitalRoute } from './capital-read-allowlist';
import {
  capitalOrderRequest, capitalRequestFingerprint, createCapitalInertTransport, type CapitalOperation,
} from './capital-transport';
import { qualifyCapitalLifecycle, type CapitalLifecycleInput } from './capital-lifecycle';

const OWNER = '10000000-0000-4000-8000-000000000001';
const ACCOUNT = '20000000-0000-4000-8000-000000000001';
const NOW = 1_700_000_000_000;
const DEAL = 'deal-1';

function identity() {
  return {
    provider: 'capital' as const, ownerId: OWNER, accountId: ACCOUNT, environment: 'demo' as const,
    currency: 'USD', currencyDigits: 2, verified: true as const, evidenceRef: 'evidence-1', observedAt: NOW - 1_000,
  };
}

function lifecycle(operation: CapitalOperation, patch: Partial<CapitalLifecycleInput> = {}): CapitalLifecycleInput {
  const request = capitalOrderRequest(operation, NOW);
  const position = operation.kind === 'closePosition' || operation.kind === 'protectPosition';
  return {
    identity: identity(), expectedIdentity: identity(),
    policy: {
      provider: 'capital', version: 'policy-1', maxAgeMs: 60_000, maxSpreadBps: 8,
      maxNotional: { minor: 1, unit: 'minor-account-currency', currency: 'USD', currencyDigits: 2, contractRef: 'unused' },
      maxLoss: { minor: 1, unit: 'minor-account-currency', currency: 'USD', currencyDigits: 2, contractRef: 'unused' },
      remainingDailyLoss: { minor: 1, unit: 'minor-account-currency', currency: 'USD', currencyDigits: 2, contractRef: 'unused' },
      minimumFreeMargin: { minor: 1, unit: 'minor-account-currency', currency: 'USD', currencyDigits: 2, contractRef: 'unused' },
    },
    permit: {
      state: 'persisted', provider: 'capital', accountId: ACCOUNT, ownerId: OWNER, environment: 'demo',
      intentId: 'intent-0001', ledgerRef: 'ledger-ref-1', fencingToken: 'fence-token-1',
      expiresAt: NOW + 60_000, uncertain: false, committed: true, winner: true,
      operation: operation.kind as CapitalLifecycleInput['permit']['operation'], dealId: DEAL,
      idempotencyKey: 'idempotency-0001', requestFingerprint: capitalRequestFingerprint(request),
    },
    snapshot: {
      authoritative: true, kind: position ? 'position' : 'workingOrder', dealId: DEAL, epic: 'EURUSD',
      direction: 'BUY', size: 0.01, referencePrice: 1.1, observedAt: NOW - 1_000, evidenceRef: 'snapshot-1',
      stop: { by: 'distance', value: 0.02 },
    },
    now: NOW, killSwitch: 'clear', killSwitchObservedAt: NOW - 1_000, userEmergencyStop: false,
    tradingAllowed: true, investorMode: false, intentId: 'intent-0001', idempotencyKey: 'idempotency-0001',
    ...patch,
  };
}

const closeFull: CapitalOperation = { kind: 'closePosition', dealId: DEAL, mode: 'full' };
const cancel: CapitalOperation = { kind: 'cancelWorkingOrder', dealId: DEAL };
const protect = (distance: number, stopMode: 'standard' | 'guaranteed' = 'standard'): CapitalOperation => ({
  kind: 'protectPosition', dealId: DEAL,
  protection: { direction: 'BUY', referencePrice: 1.1, stopMode, hedging: false, stop: { by: 'distance', value: distance } },
});

function transport(respond: (request: { method: string; path: string }) => Promise<{ status: number; body: unknown }>) {
  const calls: string[] = [];
  const port: CapitalOpeningServerPort = {
    async rpc(name) { calls.push(name); throw new Error(`ledger ${name}`); },
    async verifyCommittedResponse() { return null; },
  };
  const seen: string[] = [];
  const plans: Array<{ financialAuthority: boolean; transportAllowed?: boolean }> = [];
  const client = createCapitalInertTransport(plan => { plans.push(plan); }, {
    qualificationOnly: true, ledger: new CapitalOpeningLedgerCandidate(port),
    respond: async request => { seen.push(`${request.method} ${request.path}`); return respond(request); },
  });
  return { client, calls, seen, plans };
}

describe('inert Capital lifecycle', () => {
  it('previews a full close and refuses a partial close without a socket', () => {
    const { client, seen, plans } = transport(async () => { throw new Error('no request'); });
    const plan = client.preview(closeFull, lifecycle(closeFull));
    expect(plan).toMatchObject({
      state: 'inert', financialAuthority: false, qualificationOnly: true, transportAllowed: false,
      request: { method: 'DELETE', path: '/positions/deal-1' },
    });
    expect(plans).toHaveLength(1);
    expect(seen).toEqual([]);
    expect(qualifyCapitalLifecycle(closeFull, lifecycle(closeFull), capitalOrderRequest, capitalRequestFingerprint).emergency).toBe('clear');
    expect(() => client.preview({ ...closeFull, mode: 'partial' }, lifecycle(closeFull))).toThrow(/CAPITAL_PARTIAL_CLOSE_CONTRACT_UNAVAILABLE/);
    expect(() => classifyCapitalRoute('DELETE', '/positions/deal-1')).toThrow(/CAPITAL_ORDER_FORBIDDEN/);
  });

  it('allows a fresh full close or cancel during an armed or user stop and still refuses amendments', () => {
    const { client, seen } = transport(async () => ({ status: 200, body: { dealReference: 'ref-1' } }));
    const armed = client.preview(closeFull, lifecycle(closeFull, { killSwitch: 'armed' }));
    expect(armed).toMatchObject({
      state: 'inert', financialAuthority: false, qualificationOnly: true, transportAllowed: false,
      request: { method: 'DELETE', path: '/positions/deal-1' },
    });
    expect(qualifyCapitalLifecycle(closeFull, lifecycle(closeFull, { killSwitch: 'armed', userEmergencyStop: true }),
      capitalOrderRequest, capitalRequestFingerprint)).toMatchObject({
      emergency: 'reduce_only', financialAuthority: false, transportAllowed: false, effect: 'close',
    });
    const stopped = client.preview(cancel, lifecycle(cancel, { userEmergencyStop: true }));
    expect(stopped).toMatchObject({
      financialAuthority: false, transportAllowed: false,
      request: { method: 'DELETE', path: '/workingorders/deal-1' },
    });
    const update: CapitalOperation = {
      kind: 'updateWorkingOrder', dealId: DEAL, level: 1.1,
      protection: { direction: 'BUY', referencePrice: 1.1, stopMode: 'standard', hedging: false, stop: { by: 'distance', value: 0.01 } },
    };
    expect(() => client.preview(protect(0.01), lifecycle(protect(0.01), { killSwitch: 'armed' }))).toThrow(/CAPITAL_EMERGENCY_STOP_ACTIVE/);
    expect(() => client.preview(update, lifecycle(update, { userEmergencyStop: true }))).toThrow(/CAPITAL_EMERGENCY_STOP_ACTIVE/);
    expect(() => client.preview(closeFull, lifecycle(closeFull, { killSwitch: 'unavailable' }))).toThrow(/CAPITAL_EMERGENCY_STOP_ACTIVE/);
    expect(() => client.preview(closeFull, lifecycle(closeFull, { killSwitchObservedAt: NOW - 120_000 }))).toThrow(/CAPITAL_EMERGENCY_STOP_STALE/);
    expect(seen).toEqual([]);
  });

  it('admits a tighter protection and refuses a wider one, a guaranteed stop, and a size change', () => {
    const { client } = transport(async () => { throw new Error('no request'); });
    const tighter = client.preview(protect(0.01), lifecycle(protect(0.01)));
    expect(tighter.request).toMatchObject({ method: 'PUT', path: '/positions/deal-1' });
    expect(tighter.request.body).not.toHaveProperty('size');
    expect(tighter.financialAuthority).toBe(false);
    const update: CapitalOperation = {
      kind: 'updateWorkingOrder', dealId: DEAL, level: 1.1,
      protection: { direction: 'BUY', referencePrice: 1.1, stopMode: 'standard', hedging: false, stop: { by: 'distance', value: 0.01 } },
    };
    const amended = client.preview(update, lifecycle(update));
    expect(amended.request).toMatchObject({ method: 'PUT', path: '/workingorders/deal-1' });
    expect(amended.request.body).not.toHaveProperty('size');
    expect(amended.financialAuthority).toBe(false);
    expect(() => client.preview(protect(0.02), lifecycle(protect(0.02)))).toThrow(/CAPITAL_RISK_NOT_REDUCED/);
    expect(() => client.preview(protect(0.01, 'guaranteed'), lifecycle(protect(0.01, 'guaranteed')))).toThrow(/CAPITAL_GSL_NOT_QUALIFIED/);
  });

  it('submits one fixture request, replays the bound reference, and reconciles a full close', async () => {
    const { client, calls, seen } = transport(async request => {
      if (request.method === 'DELETE') return { status: 200, body: { dealReference: 'ref-1' } };
      return { status: 200, body: {
        dealReference: 'ref-1', dealId: DEAL, epic: 'EURUSD', direction: 'BUY', size: 0.01,
        dealStatus: 'ACCEPTED', status: 'CLOSED', affectedDeals: [], commission: 4,
      } };
    });
    const submitted = await client.submit(closeFull, lifecycle(closeFull));
    expect(submitted).toMatchObject({ state: 'submitted', reference: 'ref-1', financialAuthority: false, tradePermission: 'NOT_TESTED', transportAllowed: false });
    const replay = await client.submit(closeFull, lifecycle(closeFull, { brokerReference: 'ref-1' }));
    expect(replay).toMatchObject({ state: 'already_bound', reference: 'ref-1', financialAuthority: false });
    const reduced = await client.reconcile(closeFull, lifecycle(closeFull, { brokerReference: 'ref-1' }));
    expect(reduced).toMatchObject({ state: 'reduced', financialAuthority: false, qualificationOnly: true });
    expect(reduced).not.toHaveProperty('commission');
    expect(seen).toEqual(['DELETE /positions/deal-1', 'GET /confirms/ref-1']);
    expect(calls).toEqual([]);
  });

  it('keeps a lost acknowledgement and a mismatched snapshot unknown', async () => {
    const lost = transport(async () => { throw new Error('ECONNRESET'); });
    expect(await lost.client.submit(cancel, lifecycle(cancel))).toMatchObject({ state: 'unknown', financialAuthority: false });
    expect(lost.calls).toEqual([]);
    const mismatched = transport(async () => ({ status: 200, body: {
      dealReference: 'ref-1', dealId: DEAL, epic: 'EURUSD', direction: 'BUY', size: 0.02,
      dealStatus: 'ACCEPTED', status: 'DELETED', affectedDeals: [],
    } }));
    expect(await mismatched.client.reconcile(cancel, lifecycle(cancel, { brokerReference: 'ref-1' }))).toMatchObject({ state: 'unknown', financialAuthority: false });
  });
});
