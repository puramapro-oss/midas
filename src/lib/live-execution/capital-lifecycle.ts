/** Distinct from the opening ledger. Fixture qualification only.
 * No socket, credential, dispatch permit, or partial close.
 * A caller flag never becomes financial authority or a tested trade permission. */
import type { CapitalAccountIdentity, CapitalRiskPolicy } from './capital-admission';
import type { CapitalOperation, CapitalRequest } from './capital-transport';

export type CapitalLifecycleKind = 'updateWorkingOrder' | 'cancelWorkingOrder' | 'protectPosition' | 'closePosition';
type Direction = 'BUY' | 'SELL';
type Stop = { by: 'level' | 'distance' | 'amount'; value: number };
type BuildRequest = (operation: CapitalOperation, now: number | null) => CapitalRequest;
type Fingerprint = (request: CapitalRequest) => string;
type Respond = (request: Readonly<CapitalRequest>) => Promise<Readonly<{ status: number; body: unknown }>>;

export type CapitalLifecycleInput = Readonly<{
  identity: CapitalAccountIdentity;
  expectedIdentity: CapitalAccountIdentity;
  policy: CapitalRiskPolicy;
  permit: Readonly<{
    state: 'persisted'; provider: 'capital'; accountId: string; ownerId: string;
    environment: 'demo' | 'live'; intentId: string; ledgerRef: string; fencingToken: string;
    expiresAt: number; uncertain: false; committed: true; winner: true;
    operation: CapitalLifecycleKind; dealId: string; idempotencyKey: string; requestFingerprint: string;
  }>;
  snapshot: Readonly<{
    authoritative: true; kind: 'position' | 'workingOrder'; dealId: string; epic: string;
    direction: Direction; size: number; referencePrice: number; stop?: Stop;
    observedAt: number; evidenceRef: string;
  }>;
  now: number;
  killSwitch: 'armed' | 'clear' | 'unavailable';
  killSwitchObservedAt: number;
  userEmergencyStop: boolean;
  tradingAllowed: true;
  investorMode: false;
  intentId: string;
  idempotencyKey: string;
  brokerReference?: string;
}>;

const KINDS = new Set<CapitalLifecycleKind>(['updateWorkingOrder', 'cancelWorkingOrder', 'protectPosition', 'closePosition']);
const text = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(value);
const opaque = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

export function isCapitalLifecycleKind(kind: string): kind is CapitalLifecycleKind {
  return KINDS.has(kind as CapitalLifecycleKind);
}

function isLifecycleInput(value: object): value is CapitalLifecycleInput {
  return 'snapshot' in value && 'permit' in value && !('opening' in value);
}

function scale(value: number): bigint {
  const rendered = value.toString();
  if (!positive(value) || /e/i.test(rendered)) throw new Error('CAPITAL_PROTECTION_INVALID');
  const [whole, fraction = ''] = rendered.split('.');
  return BigInt(`${whole}${fraction.padEnd(8, '0').slice(0, 8)}`);
}

function assertIdentity(input: CapitalLifecycleInput) {
  const account = input.identity;
  const expected = input.expectedIdentity;
  if (!account || account.provider !== 'capital' || account.verified !== true || !text(account.ownerId) ||
      !text(account.accountId) || !text(account.evidenceRef) || !['demo', 'live'].includes(account.environment) ||
      !/^[A-Z]{3}$/.test(account.currency) || !Number.isInteger(account.currencyDigits) ||
      account.currencyDigits < 0 || account.currencyDigits > 8) throw new Error('CAPITAL_IDENTITY_UNPROVEN');
  if (['ownerId', 'accountId', 'environment', 'currency', 'currencyDigits'].some(key =>
    account[key as keyof CapitalAccountIdentity] !== expected[key as keyof CapitalAccountIdentity])) {
    throw new Error('CAPITAL_ACCOUNT_MISMATCH');
  }
}

function fresh(time: number, now: number, maxAgeMs: number) {
  return Number.isFinite(time) && time >= 0 && time <= now && now - time <= maxAgeMs;
}

function assertFresh(input: CapitalLifecycleInput) {
  const policy = input.policy;
  if (!policy || policy.provider !== 'capital' || !text(policy.version) || !positive(policy.maxAgeMs) || !Number.isFinite(input.now) || input.now < 0) {
    throw new Error('CAPITAL_POLICY_REQUIRED');
  }
  if (!fresh(input.killSwitchObservedAt, input.now, policy.maxAgeMs)) throw new Error('CAPITAL_EMERGENCY_STOP_STALE');
  if (![input.identity.observedAt, input.expectedIdentity.observedAt, input.snapshot.observedAt].every(time => fresh(time, input.now, policy.maxAgeMs))) {
    throw new Error('CAPITAL_SNAPSHOT_STALE');
  }
}

function assertPermit(input: CapitalLifecycleInput, operation: CapitalOperation, fingerprint: string) {
  const permit = input.permit;
  const snapshot = input.snapshot;
  if (!permit || permit.state !== 'persisted' || permit.provider !== 'capital' || permit.uncertain !== false ||
      permit.committed !== true || permit.winner !== true || permit.operation !== operation.kind ||
      permit.dealId !== snapshot.dealId || permit.ownerId !== input.identity.ownerId ||
      permit.accountId !== input.identity.accountId || permit.environment !== input.identity.environment ||
      permit.intentId !== input.intentId || permit.idempotencyKey !== input.idempotencyKey ||
      !text(input.intentId) || !text(input.idempotencyKey) || !text(permit.ledgerRef) || !text(permit.fencingToken) ||
      !/^[a-f0-9]{64}$/.test(fingerprint) || permit.requestFingerprint !== fingerprint ||
      !Number.isFinite(permit.expiresAt) || permit.expiresAt <= input.now) {
    throw new Error('CAPITAL_DURABLE_PERMIT_UNPROVEN');
  }
}

function assertSnapshot(operation: CapitalOperation, input: CapitalLifecycleInput) {
  const snapshot = input.snapshot;
  if (!snapshot || snapshot.authoritative !== true || !opaque(snapshot.dealId) || !text(snapshot.epic) ||
      !text(snapshot.evidenceRef) || (snapshot.direction !== 'BUY' && snapshot.direction !== 'SELL') ||
      !positive(snapshot.size) || !positive(snapshot.referencePrice)) throw new Error('CAPITAL_SNAPSHOT_UNPROVEN');
  const position = operation.kind === 'protectPosition' || operation.kind === 'closePosition';
  if (snapshot.kind !== (position ? 'position' : 'workingOrder')) throw new Error('CAPITAL_SNAPSHOT_KIND_MISMATCH');
  if ('dealId' in operation && operation.dealId !== snapshot.dealId) throw new Error('CAPITAL_SNAPSHOT_DEAL_MISMATCH');
}

function assertTighter(operation: Extract<CapitalOperation, { kind: 'protectPosition' | 'updateWorkingOrder' }>, input: CapitalLifecycleInput) {
  const current = input.snapshot.stop;
  if (!current) throw new Error('CAPITAL_SNAPSHOT_STOP_UNPROVEN');
  if (operation.protection.stop.by !== current.by) throw new Error('CAPITAL_PROTECTION_UNIT_CHANGED');
  const reference = operation.kind === 'updateWorkingOrder' ? operation.level : input.snapshot.referencePrice;
  const next = operation.protection.stop.by === 'level'
    ? (input.snapshot.direction === 'BUY' ? reference - operation.protection.stop.value : operation.protection.stop.value - reference)
    : operation.protection.stop.value;
  const previous = current.by === 'level'
    ? (input.snapshot.direction === 'BUY' ? input.snapshot.referencePrice - current.value : current.value - input.snapshot.referencePrice)
    : current.value;
  if (!(scale(next) < scale(previous))) throw new Error('CAPITAL_RISK_NOT_REDUCED');
}

function flags() {
  return {
    qualificationOnly: true as const, transportAllowed: false as const, financialAuthority: false as const,
    tradePermission: 'NOT_TESTED' as const, gsl: 'NOT_TESTED' as const, currencyConversion: 'NOT_MEASURED' as const,
    ownFundsGate: 'not_applicable_reduce_only' as const,
  };
}

function emergencyOf(kind: CapitalLifecycleKind, input: CapitalLifecycleInput): 'clear' | 'reduce_only' {
  const userStop = input.userEmergencyStop !== false;
  if (input.killSwitch === 'clear' && !userStop) return 'clear';
  const pureReduction = kind === 'closePosition' || kind === 'cancelWorkingOrder';
  if (input.killSwitch === 'armed' && pureReduction) return 'reduce_only';
  if (input.killSwitch === 'clear' && userStop && pureReduction) return 'reduce_only';
  throw new Error('CAPITAL_EMERGENCY_STOP_ACTIVE');
}

export function qualifyCapitalLifecycle(operation: CapitalOperation, value: object, build: BuildRequest, fingerprintOf: Fingerprint) {
  if (!isCapitalLifecycleKind(operation.kind) || !value || !isLifecycleInput(value)) throw new Error('CAPITAL_LIFECYCLE_CONTRACT_REQUIRED');
  if (value.tradingAllowed !== true || value.investorMode !== false) throw new Error('CAPITAL_PERMISSION_DENIED');
  assertIdentity(value);
  assertFresh(value);
  assertSnapshot(operation, value);
  const emergency = emergencyOf(operation.kind, value);
  if ((operation.kind === 'protectPosition' || operation.kind === 'updateWorkingOrder') && operation.protection.stopMode === 'guaranteed') {
    throw new Error('CAPITAL_GSL_NOT_QUALIFIED');
  }
  const built = build(operation, value.now);
  if (operation.kind === 'protectPosition' || operation.kind === 'updateWorkingOrder') assertTighter(operation, value);
  const request = Object.freeze({ ...built, ...(built.body ? { body: Object.freeze({ ...built.body }) } : {}) });
  if (request.body && Object.hasOwn(request.body, 'size')) throw new Error('CAPITAL_RISK_WIDENED');
  assertPermit(value, operation, fingerprintOf(request));
  const effect = operation.kind === 'closePosition' ? 'close'
    : operation.kind === 'cancelWorkingOrder' ? 'cancel'
      : operation.kind === 'protectPosition' ? 'protect' : 'amend';
  return Object.freeze({ ...flags(), emergency, provider: 'capital' as const,
    operation: operation.kind, dealId: value.snapshot.dealId, epic: value.snapshot.epic, size: value.snapshot.size, effect, request });
}

function document(body: unknown): Record<string, unknown> | undefined {
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : undefined;
}

function interpret(status: number, body: unknown, input: CapitalLifecycleInput, kind: CapitalLifecycleKind) {
  const result = document(body);
  const affected = Array.isArray(result?.affectedDeals) ? result.affectedDeals : null;
  const affectedId = affected?.length === 1 ? document(affected[0])?.dealId : undefined;
  const sameDeal = result?.dealId === input.snapshot.dealId && (affected?.length === 0 || affectedId === input.snapshot.dealId);
  const sameExposure = result?.epic === input.snapshot.epic && result?.direction === input.snapshot.direction && result?.size === input.snapshot.size;
  const base = { ...flags(), dealId: input.snapshot.dealId };
  if (status !== 200 || !result || !opaque(result.dealReference) || result.dealStatus !== 'ACCEPTED' || !sameDeal || !sameExposure || (affected && affected.length > 1)) {
    return Object.freeze({ ...base, state: 'unknown' as const });
  }
  const reduced = (kind === 'closePosition' || kind === 'cancelWorkingOrder') && (result.status === 'CLOSED' || result.status === 'DELETED');
  const matched = (kind === 'protectPosition' || kind === 'updateWorkingOrder') && (result.status === 'OPEN' || result.status === 'AMENDED');
  if (reduced) return Object.freeze({ ...base, state: 'reduced' as const, reference: result.dealReference });
  if (matched) return Object.freeze({ ...base, state: 'matched_snapshot' as const, reference: result.dealReference });
  return Object.freeze({ ...base, state: 'unknown' as const });
}

export async function submitCapitalLifecycle(operation: CapitalOperation, value: object, respond: Respond, build: BuildRequest, fingerprintOf: Fingerprint) {
  const qualified = qualifyCapitalLifecycle(operation, value, build, fingerprintOf);
  if (isLifecycleInput(value) && value.brokerReference) {
    return Object.freeze({ ...flags(), state: 'already_bound' as const, reference: value.brokerReference });
  }
  try {
    const reply = await respond(qualified.request);
    const reference = document(reply.body)?.dealReference;
    if (reply.status === 200 && opaque(reference)) {
      return Object.freeze({ ...flags(), state: 'submitted' as const, reference });
    }
  } catch { /* A lost acknowledgement is not proof that no deal exists. */ }
  return Object.freeze({ ...flags(), state: 'unknown' as const });
}

export async function reconcileCapitalLifecycle(operation: CapitalOperation, value: object, respond: Respond, build: BuildRequest, fingerprintOf: Fingerprint) {
  const qualified = qualifyCapitalLifecycle(operation, value, build, fingerprintOf);
  if (!isLifecycleInput(value) || !opaque(value.brokerReference)) return Object.freeze({ ...flags(), state: 'unknown' as const, dealId: qualified.dealId });
  try {
    const reply = await respond(Object.freeze({ method: 'GET', path: `/confirms/${value.brokerReference}` }));
    return interpret(reply.status, reply.body, value, operation.kind as CapitalLifecycleKind);
  } catch {
    return Object.freeze({ ...flags(), state: 'unknown' as const, dealId: qualified.dealId });
  }
}

export function previewCapitalLifecycle(operation: CapitalOperation, value: object, observer: (plan: Readonly<{
  state: 'inert'; request: Readonly<CapitalRequest>; financialAuthority: false;
}>) => void, build: BuildRequest, fingerprintOf: Fingerprint) {
  const qualified = qualifyCapitalLifecycle(operation, value, build, fingerprintOf);
  const plan = Object.freeze({ state: 'inert' as const, request: qualified.request, financialAuthority: false as const,
    qualificationOnly: true as const, transportAllowed: false as const });
  observer(plan);
  return plan;
}
