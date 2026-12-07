/** Unwired inert candidate. Source SHA256: 24078ed757fb8f7df5ad920a29a8c7eef10d4497e73ac2c37db935d750ea2fe8.
 * Synthetic responses and a ledger test port. Ledger observation is not a transmission permit. */
import { createHash } from 'node:crypto';
import { qualifyCapitalInertAdmission, type CapitalQualificationInput } from './capital-admission';
import { capitalOpeningFingerprint, CapitalOpeningLedgerCandidate, type CapitalOpeningRequest,
  type OpeningConsumptionRequest } from './capital-opening-ledger';
import { isCapitalLifecycleKind, previewCapitalLifecycle, reconcileCapitalLifecycle,
  submitCapitalLifecycle, type CapitalLifecycleInput } from './capital-lifecycle';

type Direction = 'BUY' | 'SELL';
type Protection = { by: 'level' | 'distance' | 'amount'; value: number };
type ProtectionContext = {
  direction: Direction;
  referencePrice: number;
  stop: Protection;
  profit?: Protection;
  stopMode: 'standard' | 'guaranteed' | 'trailing';
  hedging: boolean;
};

type Entry = { epic: string; size: number; protection: ProtectionContext };
type WorkingTerms = { level: number; expiresUtc?: string };
export type CapitalOperation =
  | (Entry & { kind: 'openPosition' })
  | (Entry & WorkingTerms & { kind: 'placeWorkingOrder'; type: 'LIMIT' | 'STOP' })
  | (WorkingTerms & { kind: 'updateWorkingOrder'; dealId: string; protection: ProtectionContext })
  | { kind: 'cancelWorkingOrder'; dealId: string }
  | { kind: 'protectPosition'; dealId: string; protection: ProtectionContext }
  | { kind: 'closePosition'; dealId: string; mode: 'full' | 'partial' };

export type CapitalRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: Record<string, string | number | boolean>;
};

const opaqueId = /^[A-Za-z0-9_-]{1,128}$/;
const epicPattern = /^[A-Za-z0-9_.-]{1,100}$/;
const utcExpiryPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

function isOpaqueId(value: unknown): value is string {
  return typeof value === 'string' && opaqueId.test(value);
}

function checkedDealId(value: string): string {
  if (!isOpaqueId(value)) throw new Error('CAPITAL_DEAL_ID_INVALID');
  return value;
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function workingTerms(terms: WorkingTerms, now: number | null): CapitalRequest['body'] {
  if (!positive(terms.level)) throw new Error('CAPITAL_WORKING_LEVEL_INVALID');
  if (terms.expiresUtc === undefined) return { level: terms.level };
  const expiry = Date.parse(`${terms.expiresUtc}Z`);
  if ((now !== null && (!Number.isFinite(now) || expiry <= now)) ||
      !utcExpiryPattern.test(terms.expiresUtc) || !Number.isFinite(expiry) ||
      new Date(expiry).toISOString().slice(0, 19) !== terms.expiresUtc) throw new Error('CAPITAL_EXPIRY_INVALID');
  return { level: terms.level, goodTillDate: terms.expiresUtc };
}

function protectionBody(config: ProtectionContext, referencePrice: number) {
  if (!positive(referencePrice) || (config.direction !== 'BUY' && config.direction !== 'SELL') ||
      typeof config.hedging !== 'boolean' || !['standard', 'guaranteed', 'trailing'].includes(config.stopMode)) {
    throw new Error('CAPITAL_PROTECTION_CONTEXT_INVALID');
  }
  const guaranteedStop = config.stopMode === 'guaranteed';
  const trailingStop = config.stopMode === 'trailing';
  if (guaranteedStop && config.hedging) throw new Error('CAPITAL_GUARANTEED_STOP_WITH_HEDGING');
  if (!config.stop || (trailingStop && config.stop.by !== 'distance')) throw new Error('CAPITAL_STOP_REQUIRED');

  const body: Record<string, number | boolean> = { guaranteedStop, trailingStop };
  const suffixes = { level: 'Level', distance: 'Distance', amount: 'Amount' };
  for (const [type, protection] of [['stop', config.stop], ['profit', config.profit]] as const) {
    if (protection === undefined) continue;
    if (!Object.hasOwn(suffixes, protection.by) || !positive(protection.value)) throw new Error('CAPITAL_PROTECTION_INVALID');
    if (protection.by === 'level') {
      const mustBeBelow = (config.direction === 'BUY') === (type === 'stop');
      if (protection.value === referencePrice || (protection.value < referencePrice) !== mustBeBelow) {
        throw new Error('CAPITAL_PROTECTION_LEVEL_WRONG_SIDE');
      }
    }
    body[`${type}${suffixes[protection.by]}`] = protection.value;
  }
  return body;
}

function entryBody(order: Entry, referencePrice: number) {
  if (typeof order.epic !== 'string' || !epicPattern.test(order.epic) || /^\.+$/.test(order.epic) || !positive(order.size)) {
    throw new Error('CAPITAL_ENTRY_INVALID');
  }
  return { epic: order.epic, size: order.size, direction: order.protection.direction,
    ...protectionBody(order.protection, referencePrice) };
}

export function capitalOrderRequest(operation: CapitalOperation, now: number | null): CapitalRequest {
  return buildCapitalOrderRequest(operation, now === null ? Number.NaN : now);
}

function buildCapitalOrderRequest(operation: CapitalOperation, now: number | null): CapitalRequest {
  switch (operation.kind) {
    case 'openPosition':
      return { method: 'POST', path: '/positions', body: entryBody(operation, operation.protection.referencePrice) };
    case 'placeWorkingOrder':
      if (operation.type !== 'LIMIT' && operation.type !== 'STOP') throw new Error('CAPITAL_WORKING_TYPE_INVALID');
      return { method: 'POST', path: '/workingorders', body: {
        ...entryBody(operation, operation.level), ...workingTerms(operation, now), type: operation.type,
      } };
    case 'updateWorkingOrder':
      return { method: 'PUT', path: `/workingorders/${checkedDealId(operation.dealId)}`, body: {
        ...workingTerms(operation, now), ...protectionBody(operation.protection, operation.level),
      } };
    case 'cancelWorkingOrder':
      return { method: 'DELETE', path: `/workingorders/${checkedDealId(operation.dealId)}` };
    case 'protectPosition':
      return { method: 'PUT', path: `/positions/${checkedDealId(operation.dealId)}`,
        body: protectionBody(operation.protection, operation.protection.referencePrice) };
    case 'closePosition':
      if (operation.mode !== 'full') throw new Error('CAPITAL_PARTIAL_CLOSE_CONTRACT_UNAVAILABLE');
      return { method: 'DELETE', path: `/positions/${checkedDealId(operation.dealId)}` };
    default:
      throw new Error('CAPITAL_OPERATION_UNSUPPORTED');
  }
}

function document(body: unknown): Record<string, unknown> | undefined {
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : undefined;
}

export function capitalAcknowledgement(status: number, body: unknown) {
  const reference = document(body)?.dealReference;
  if (status === 200 && isOpaqueId(reference)) return { state: 'submitted', reference } as const;
  // A timeout, malformed acknowledgement or HTTP failure cannot prove absence of an order.
  return { state: 'unknown' } as const;
}

export function capitalConfirmationRequest(reference: string): CapitalRequest {
  if (!isOpaqueId(reference)) throw new Error('CAPITAL_DEAL_REFERENCE_INVALID');
  return { method: 'GET', path: `/confirms/${reference}` };
}

type ExpectedDeal = { reference: string; epic: string; direction: Direction; size: number; dealId?: string };

export function capitalConfirmation(status: number, body: unknown, expected: ExpectedDeal) {
  const result = document(body);
  if (status !== 200 || !result || !isOpaqueId(expected.reference) || result.dealReference !== expected.reference ||
      result.epic !== expected.epic || result.direction !== expected.direction ||
      !positive(expected.size) || !positive(result.size) || result.size !== expected.size) return { state: 'unknown' } as const;

  if (result.dealStatus === 'REJECTED' && result.status === 'REJECTED' &&
      Array.isArray(result.affectedDeals) && result.affectedDeals.length === 0 && expected.dealId === undefined) {
    return { state: 'rejected_without_affected_deals', reference: expected.reference } as const;
  }
  if (result.dealStatus !== 'ACCEPTED' || typeof result.status !== 'string' || result.status === 'REJECTED' ||
      !isOpaqueId(result.dealId) || !Array.isArray(result.affectedDeals) ||
      result.affectedDeals.length > 1) return { state: 'unknown' } as const;
  const affected = document(result.affectedDeals[0]);
  if ((result.affectedDeals.length === 1 && !isOpaqueId(affected?.dealId)) ||
      (expected.dealId !== undefined && !isOpaqueId(expected.dealId)) ||
      (expected.dealId !== undefined && expected.dealId !== result.dealId && expected.dealId !== affected?.dealId)) {
    return { state: 'unknown' } as const;
  }

  // Confirmation identifies a deal. Position/order snapshots and attributable fees are required to finalize exposure.
  return { state: 'verify_exposure', reference: expected.reference, dealId: result.dealId,
    affectedDealId: typeof affected?.dealId === 'string' ? affected.dealId : undefined } as const;
}

/** Canonical fingerprint for local JSON requests, not an approval or provider idempotency key. */
export function capitalRequestFingerprint(request: CapitalRequest): string {
  const body = request.body ? Object.fromEntries(Object.keys(request.body).sort().map(key => [key, request.body![key]])) : undefined;
  return createHash('sha256').update(JSON.stringify({ method: request.method, path: request.path, body })).digest('hex');
}


type CapitalInertSubmission = Readonly<ReturnType<typeof capitalAcknowledgement> & { financialAuthority: false }>;

type CapitalInertExecution = Readonly<{
  qualificationOnly: true;
  ledger: CapitalOpeningLedgerCandidate;
  respond(request: Readonly<CapitalRequest>): Promise<Readonly<{ status: number; body: unknown }>>;
}>;

type CapitalInertOpening = Readonly<{
  opening: CapitalOpeningRequest;
  reservation: OpeningConsumptionRequest;
}>;

function freezeRequest(request: CapitalRequest): Readonly<CapitalRequest> {
  return Object.freeze({ ...request, ...(request.body ? { body: Object.freeze({ ...request.body }) } : {}) });
}


function boundOpening(operation: CapitalOperation, input: CapitalInertOpening, now: number | null):
  Pick<ExpectedDeal, 'epic' | 'size' | 'direction'> & {
    reservation: OpeningConsumptionRequest;
    request: Readonly<CapitalRequest>;
    goodTillDate: string | number | boolean | undefined;
  } {
  if (operation.kind !== 'openPosition' && operation.kind !== 'placeWorkingOrder') {
    throw new Error('CAPITAL_OPERATION_ADMISSION_UNAVAILABLE');
  }
  const opening = Object.freeze({ ...input.opening });
  const reservation = Object.freeze({ ...input.reservation });
  const request = freezeRequest(buildCapitalOrderRequest(operation, now));
  const { epic, size, direction, goodTillDate } = request.body ?? {};
  if (!isOpaqueId(reservation.reservationId) || typeof epic !== 'string' || !positive(size) ||
      (direction !== 'BUY' && direction !== 'SELL') || opening.operation !== operation.kind ||
      opening.target !== epic || opening.quantity !== String(size) ||
      opening.orderFingerprint !== capitalRequestFingerprint(request) ||
      reservation.ownerId !== opening.ownerId || reservation.accountId !== opening.accountId ||
      reservation.accountFence !== opening.accountFence ||
      reservation.fingerprint !== capitalOpeningFingerprint(opening)) {
    throw new Error('CAPITAL_RESERVATION_BINDING_MISMATCH');
  }
  return { reservation, request, epic, size, direction, goodTillDate };
}

function unknownSubmission(): CapitalInertSubmission {
  return Object.freeze({ state: 'unknown', financialAuthority: false });
}

/** Qualification transport. The injected responder is a fixture, with no broker credentials or session.
 * The existing ledger remains the only source of a fresh consumption winner.
 */
export function createCapitalInertTransport(observer: (plan: Readonly<{
  state: 'inert'; request: Readonly<CapitalRequest>; financialAuthority: false;
}>) => void, execution?: CapitalInertExecution) {
  if (typeof observer !== 'function') throw new Error('CAPITAL_INERT_OBSERVER_REQUIRED');
  if (execution && (execution.qualificationOnly !== true ||
      !(execution.ledger instanceof CapitalOpeningLedgerCandidate) || typeof execution.respond !== 'function')) {
    throw new Error('CAPITAL_INERT_EXECUTION_REQUIRED');
  }
  const { ledger, respond } = execution ?? {};
  return Object.freeze({

    async submit(operation: CapitalOperation, input: CapitalInertOpening | CapitalLifecycleInput): Promise<CapitalInertSubmission | Awaited<ReturnType<typeof submitCapitalLifecycle>>> {
      if (isCapitalLifecycleKind(operation.kind)) {
        if (!respond) throw new Error('CAPITAL_INERT_EXECUTION_REQUIRED');
        return submitCapitalLifecycle(operation, input, respond, buildCapitalOrderRequest, capitalRequestFingerprint);
      }
      if (!ledger || !respond) throw new Error('CAPITAL_INERT_EXECUTION_REQUIRED');
      const { reservation, request, goodTillDate } = boundOpening(operation, input as CapitalInertOpening, Date.now());
      try {
        const observation = await ledger.consumeCapitalOpening(reservation);
        if (!observation.qualificationOnly || observation.transportAllowed || observation.financialAuthority ||
            !observation.candidateWinner || !observation.dispatchFence) return unknownSubmission();
        if (typeof goodTillDate === 'string' && Date.parse(goodTillDate + 'Z') <= Date.now()) {
          return unknownSubmission();
        }
        const reply = await respond(request);
        const acknowledgement = capitalAcknowledgement(reply.status, reply.body);
        if (acknowledgement.state !== 'submitted') return unknownSubmission();

        await ledger.bindCapitalBrokerReference(reservation, observation.dispatchFence, acknowledgement.reference);
        return Object.freeze({ ...acknowledgement, financialAuthority: false });
      } catch {
        return unknownSubmission();
      }
    },
    async reconcile(operation: CapitalOperation, input: CapitalInertOpening | CapitalLifecycleInput): Promise<ReturnType<typeof capitalConfirmation> | Awaited<ReturnType<typeof reconcileCapitalLifecycle>>> {
      if (isCapitalLifecycleKind(operation.kind)) {
        if (!respond) return { state: 'unknown' };
        return reconcileCapitalLifecycle(operation, input, respond, buildCapitalOrderRequest, capitalRequestFingerprint);
      }
      if (!ledger || !respond) return { state: 'unknown' };
      try {
        const { reservation, epic, direction, size } = boundOpening(operation, input as CapitalInertOpening, null);
        const reference = await ledger.readCapitalBrokerReference(reservation);
        if (!reference) return { state: 'unknown' };
        const reply = await respond(freezeRequest(capitalConfirmationRequest(reference)));
        return capitalConfirmation(reply.status, reply.body, { reference, epic, direction, size });
      } catch {
        return { state: 'unknown' };
      }
    },
    preview(operation: CapitalOperation, input: CapitalQualificationInput | CapitalLifecycleInput) {
      if (isCapitalLifecycleKind(operation.kind)) {
        return previewCapitalLifecycle(operation, input, observer, buildCapitalOrderRequest, capitalRequestFingerprint);
      }
      const opening = input as CapitalQualificationInput;
      const admission = qualifyCapitalInertAdmission(opening);
      if (operation.kind !== 'openPosition' && operation.kind !== 'placeWorkingOrder') {
        throw new Error('CAPITAL_OPERATION_ADMISSION_UNAVAILABLE');
      }
      if (operation.kind !== opening.operation || operation.epic !== admission.epic || operation.size !== admission.size) {
        throw new Error('CAPITAL_INTENT_MISMATCH');
      }
      const request = capitalOrderRequest(operation, opening.now);
      if (capitalRequestFingerprint(request) !== opening.requestFingerprint) throw new Error('CAPITAL_REQUEST_FINGERPRINT_MISMATCH');
      const frozen = Object.freeze({ ...request, ...(request.body ? { body: Object.freeze({ ...request.body }) } : {}) });
      const plan = Object.freeze({ state: 'inert' as const, request: frozen, financialAuthority: false as const });
      observer(plan);
      return plan;
    },
  });
}
