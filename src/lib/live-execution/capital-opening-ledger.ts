import { createHash } from 'node:crypto';

/** Inert server-port candidate. Not wired to service/engine/Capital transport.
 * Producer contracts below require real server authentication, provenance and
 * commit-before-response qualification. Types and caller booleans prove none
 * of those. This module deliberately issues NO CapitalDurableDispatchPermit.
 */
export interface CapitalOpeningRequest {
  readonly version: 'opening-v1';
  readonly ownerId: string;
  readonly accountId: string;
  readonly environment: 'demo' | 'live';
  readonly currency: string;
  readonly currencyDigits: string;
  readonly decisionId: string;
  readonly intentId: string;
  readonly idempotencyKey: string;
  readonly operation: 'openPosition' | 'placeWorkingOrder';
  readonly target: string;
  /** Authenticated producer hash of FULL normalized order: side/type/volume,
   * instrument, price, SL/TP, expiry and all provider-affecting parameters. */
  readonly orderFingerprint: string;
  /** Canonical positive decimal strings, account MAJOR currency, never JS float. */
  readonly quantity: string;
  readonly netRisk: string;
  readonly snapshotRevision: string;
  readonly riskRevision: string;
  readonly policyRevision: string;
  readonly accountFence: string;
  readonly costEvidenceRef: string;
}

export const CAPITAL_OPENING_FIELDS = [
  'version', 'ownerId', 'accountId', 'environment', 'currency', 'currencyDigits',
  'decisionId', 'intentId', 'idempotencyKey', 'operation', 'target', 'orderFingerprint', 'quantity',
  'netRisk', 'snapshotRevision', 'riskRevision', 'policyRevision', 'accountFence', 'costEvidenceRef',
] as const satisfies readonly (keyof CapitalOpeningRequest)[];

type OpeningRpc = 'reserve_capital_opening' | 'consume_capital_opening' | 'reconcile_capital_opening'
  | 'bind_capital_broker_reference' | 'read_capital_broker_reference';
export interface OpeningCommitBinding {
  readonly rpc: OpeningRpc;
  readonly ownerId: string;
  readonly accountId: string;
  readonly transactionId: string;
}
/** MUST be implemented by a separately owned, authenticated server boundary.
 * No implementation/default is provided. A readback of a consumption row is
 * NOT a fresh winner and cannot satisfy commit provenance for a lost response.
 * PostgREST tx=rollback, forged receipts or uncertain commit must be rejected.
 */
export interface CapitalOpeningServerPort {
  rpc(name: OpeningRpc, args: Record<string, unknown>): PromiseLike<{
    data: unknown; error: unknown;
  }>;
  verifyCommittedResponse(binding: OpeningCommitBinding): Promise<{
    readonly transactionId: string;
    readonly accountId: string;
    readonly ownerId: string;
    readonly rpc: OpeningRpc;
    readonly evidenceRef: string;
  } | null>;
}

/** Producer responsibilities; NOT a registration API or permission grant.
 * Account: authenticated physical Capital identity/env, no connection aliases,
 * net-of-credit current/UTC-midnight capital, all-author positions/orders,
 * bounded costs, loss and freshness; serialized account row/revisions.
 * Intent: server-owned request fingerprint, sizing/SL/cost evidence and expiry.
 * Fill: authenticated event + monotonic cumulative quantity/snapshot revision;
 * definitive close includes realized loss in that current account snapshot.
 * These producers are absent: integration remains HOLD until named/bound/QA'd.
 */
export interface CapitalOpeningProducerReferences {
  readonly accountIdentityProducer: string;
  readonly policyAndAllAuthorSnapshotProducer: string;
  readonly intentSizingAndCostsProducer: string;
  readonly authenticatedReconciliationProducer: string;
  readonly commitBoundaryProducer: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REVISION = /^[1-9][0-9]{0,17}$/;
const DECIMAL = /^(0|[1-9][0-9]{0,29})(\.[0-9]{0,17}[1-9])?$/;
const HASH = /^[a-f0-9]{64}$/;
function text(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max && !value.includes('\0');
}
function requireIdentity(ownerId: string, accountId: string) {
  if (!UUID.test(ownerId) || !UUID.test(accountId)) throw new Error('OPENING_IDENTITY_INVALID');
}
function canonicalRequest(request: CapitalOpeningRequest): CapitalOpeningRequest {
  requireIdentity(request.ownerId, request.accountId);
  if (Object.keys(request).length !== CAPITAL_OPENING_FIELDS.length ||
      CAPITAL_OPENING_FIELDS.some(key => !text(request[key], 1, 512)) || request.version !== 'opening-v1' ||
      !['demo', 'live'].includes(request.environment) || !/^[A-Z]{3}$/.test(request.currency) ||
      !/^[0-8]$/.test(request.currencyDigits) || !UUID.test(request.accountFence) ||
      !['openPosition', 'placeWorkingOrder'].includes(request.operation) ||
      !text(request.target, 1, 256) || !HASH.test(request.orderFingerprint) || !text(request.policyRevision, 1, 128) ||
      [request.decisionId, request.intentId, request.idempotencyKey].some(value => !text(value, 8, 128)) ||
      [request.quantity, request.netRisk].some(value => !DECIMAL.test(value) || value === '0') ||
      [request.snapshotRevision, request.riskRevision].some(value => !REVISION.test(value))) {
    throw new Error('OPENING_CANONICAL_REQUEST_REQUIRED');
  }
  return Object.freeze({ ...request });
}
export function capitalOpeningFingerprint(request: CapitalOpeningRequest): string {
  const canonical = canonicalRequest(request);
  const framed = CAPITAL_OPENING_FIELDS.map(key => {
    const value = canonical[key];
    return `${Buffer.byteLength(value, 'utf8')}:${value}`;
  }).join('');
  return createHash('sha256').update(framed, 'utf8').digest('hex');
}

interface OpeningReservation {
  readonly reservationId: string;
  readonly fingerprint: string;
}
export interface OpeningConsumptionRequest extends OpeningReservation {
  readonly ownerId: string;
  readonly accountId: string;
  readonly expectedRiskRevision: string;
  readonly accountFence: string;
}
type OpeningReferenceRequest = OpeningReservation & Readonly<{ ownerId: string; accountId: string }>;

function isBrokerReference(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

const INERT = { qualificationOnly: true, transportAllowed: false, financialAuthority: false } as const;

export class CapitalOpeningLedgerCandidate {
  constructor(private readonly port: CapitalOpeningServerPort | null) {}

  private async committed(rpc: OpeningRpc, ownerId: string, accountId: string,
    args: Record<string, unknown>): Promise<Record<string, unknown>> {
    requireIdentity(ownerId, accountId);
    if (!this.port || typeof this.port.verifyCommittedResponse !== 'function') {
      throw new Error('OPENING_AUTHENTICATED_SERVER_PORT_REQUIRED');
    }
    // One attempt only. Any exception/malformed/lost response may have committed.
    // The caller must reconcile; never retry transport or manufacture a winner.
    let response: { data: unknown; error: unknown };
    try { response = await this.port.rpc(rpc, args); }
    catch { throw new Error('OPENING_RPC_OUTCOME_UNKNOWN'); }
    if (response.error || !response.data || typeof response.data !== 'object' || Array.isArray(response.data)) {
      throw new Error('OPENING_RPC_OUTCOME_UNKNOWN');
    }
    const row = Object.freeze({ ...response.data }) as Readonly<Record<string, unknown>>;
    if (typeof row.transactionId !== 'string' || !/^[1-9][0-9]{0,24}$/.test(row.transactionId)) {
      throw new Error('OPENING_COMMIT_UNPROVEN');
    }
    let proof: Awaited<ReturnType<CapitalOpeningServerPort['verifyCommittedResponse']>>;
    try { proof = await this.port.verifyCommittedResponse({ rpc, ownerId, accountId, transactionId: row.transactionId }); }
    catch { throw new Error('OPENING_COMMIT_UNPROVEN'); }
    if (!proof || proof.rpc !== rpc || proof.transactionId !== row.transactionId ||
        proof.ownerId !== ownerId || proof.accountId !== accountId || !text(proof.evidenceRef, 1, 512)) {
      throw new Error('OPENING_COMMIT_UNPROVEN');
    }
    return row;
  }

  async reserveCapitalOpening(request: CapitalOpeningRequest) {
    const canonical = canonicalRequest(request);
    const fingerprint = capitalOpeningFingerprint(canonical);
    const row = await this.committed('reserve_capital_opening', canonical.ownerId, canonical.accountId, {
      p_owner: canonical.ownerId, p_account: canonical.accountId, p_request: canonical, p_fingerprint: fingerprint,
    });
    if (typeof row.created !== 'boolean' || row.fingerprint !== fingerprint ||
        typeof row.reservationId !== 'string' || !UUID.test(row.reservationId) ||
        typeof row.riskRevision !== 'string' || !REVISION.test(row.riskRevision) ||
        !['reserved', 'unknown', 'reconciled', 'closed'].includes(String(row.state))) {
      throw new Error('OPENING_RESERVATION_RESPONSE_INVALID');
    }
    return Object.freeze({ ...INERT, created: row.created, reservationId: row.reservationId,
      fingerprint, riskRevision: row.riskRevision, state: String(row.state) });
  }

  async consumeCapitalOpening(input: OpeningConsumptionRequest) {
    const request = Object.freeze({ ...input });
    requireIdentity(request.ownerId, request.accountId);
    if (!UUID.test(request.reservationId) || !HASH.test(request.fingerprint) ||
        !REVISION.test(request.expectedRiskRevision) || !UUID.test(request.accountFence)) {
      throw new Error('OPENING_CONSUMPTION_REQUEST_INVALID');
    }
    const row = await this.committed('consume_capital_opening', request.ownerId, request.accountId, {
      p_owner: request.ownerId, p_account: request.accountId, p_reservation: request.reservationId,
      p_fingerprint: request.fingerprint, p_expected_revision: request.expectedRiskRevision,
      p_account_fence: request.accountFence,
    });
    if (typeof row.winner !== 'boolean' || row.reservationId !== request.reservationId ||
        row.fingerprint !== request.fingerprint || (row.winner && (row.state !== 'unknown' ||
          typeof row.dispatchFence !== 'string' || !UUID.test(row.dispatchFence)))) {
      throw new Error('OPENING_CONSUMPTION_RESPONSE_INVALID');
    }
    // This observation is intentionally incompatible with an actual transport
    // permit. Future owner wiring requires qualified identity/policy/commit and
    // single-use handoff at the real transmission boundary, not this boolean.
    return Object.freeze({ ...INERT, candidateWinner: row.winner,
      reservationId: request.reservationId, fingerprint: request.fingerprint,
      dispatchFence: row.winner ? String(row.dispatchFence) : null });
  }


  private async brokerReference(rpc: 'bind_capital_broker_reference' | 'read_capital_broker_reference',
    input: OpeningReferenceRequest, bind?: Readonly<{ dispatchFence: string; reference: string }>) {
    const { ownerId, accountId, reservationId, fingerprint } = input;
    if (!UUID.test(reservationId) || !HASH.test(fingerprint)) throw new Error('OPENING_REFERENCE_BINDING_INVALID');
    if (bind && (!UUID.test(bind.dispatchFence) || !isBrokerReference(bind.reference))) {
      throw new Error('OPENING_REFERENCE_BINDING_INVALID');
    }
    const row = await this.committed(rpc, ownerId, accountId, {
      p_owner: ownerId, p_account: accountId, p_reservation: reservationId, p_fingerprint: fingerprint,
      ...(bind && { p_dispatch_fence: bind.dispatchFence, p_reference: bind.reference }),
    });
    if (row.reservationId !== reservationId || row.fingerprint !== fingerprint ||
        (row.reference !== null && !isBrokerReference(row.reference)) ||
        (bind && row.reference !== bind.reference)) throw new Error('OPENING_REFERENCE_RESPONSE_INVALID');
    return row.reference;
  }

  bindCapitalBrokerReference(input: OpeningReferenceRequest, dispatchFence: string, reference: string) {
    return this.brokerReference('bind_capital_broker_reference', input, { dispatchFence, reference });
  }

  readCapitalBrokerReference(input: OpeningReferenceRequest) {
    return this.brokerReference('read_capital_broker_reference', input);
  }

  async reconcileCapitalOpening(ownerId: string, accountId: string, eventId: string) {
    if (!text(eventId, 1, 256)) throw new Error('OPENING_FILL_EVENT_INVALID');
    const row = await this.committed('reconcile_capital_opening', ownerId, accountId, {
      p_owner: ownerId, p_account: accountId, p_event_id: eventId,
    });
    if (typeof row.applied !== 'boolean' || !['applied', 'held', 'stale'].includes(String(row.outcome)) ||
        (row.applied && row.outcome !== 'applied')) throw new Error('OPENING_FILL_RESPONSE_INVALID');
    return Object.freeze({ ...INERT, applied: row.applied, outcome: String(row.outcome) });
  }
}
