/** Pure, bounded observation contract. No provider I/O or durable adoption.
 * The caller must obtain the account identity and initial createdAt from the
 * original durable intent, not from an untrusted request or updatedAt.
 */
export type DiscoveryScope = Readonly<{
  provider: 'kraken' | 'metaapi'; ownerId: string; credentialOwnerId: string; accountId: string;
}>;
export type DiscoveryRequest = DiscoveryScope & Readonly<{
  clientOrderId: string; symbol: string; side: 'buy' | 'sell'; type: 'market' | 'limit';
  quantity: number; createdAt: number;
}>;
export type DiscoveryLimits = Readonly<{
  pageSize: number; maxPages: number; maxRows: number; maxWindowMs: number;
  maxObservationAgeMs: number; maxDurationMs: number; clockSkewMs: number;
}>;
export type OrderDiscoveryPlan = Readonly<{
  request: DiscoveryRequest; plannedAt: number; from: number; to: number;
  sources: readonly ['open', 'closed']; limits: DiscoveryLimits;
}>;
export type OrderDiscoveryCandidate = Readonly<{
  providerOrderId: string; clientOrderId: string; accountId: string; ownerId: string;
  provider: 'kraken' | 'metaapi'; symbol: string; side: 'buy' | 'sell'; type: 'market' | 'limit';
  quantity: number; createdAt: number;
}>;
const NO_AUTHORITY = Object.freeze({ canAdopt: false, canConfirm: false, canResubmit: false } as const);
export type DiscoveryUnknown = typeof NO_AUTHORITY & { status: 'unknown'; reason: string };
export type DiscoveryResult = DiscoveryUnknown | (typeof NO_AUTHORITY & {
  status: 'candidate'; candidate: OrderDiscoveryCandidate;
  evidence: Readonly<{ pages: number; rows: number; completedAt: number }>;
});
const DEFAULT_LIMITS: DiscoveryLimits = Object.freeze({
  pageSize: 100, maxPages: 10, maxRows: 1000, maxWindowMs: 3_600_000,
  maxObservationAgeMs: 5000, maxDurationMs: 8000, clockSkewMs: 1000,
});
const MAX_LIMITS: DiscoveryLimits = Object.freeze({
  pageSize: 100, maxPages: 20, maxRows: 1000, maxWindowMs: 86_400_000,
  maxObservationAgeMs: 5000, maxDurationMs: 10_000, clockSkewMs: 5000,
});
const unknown = (reason: string): DiscoveryUnknown => ({ ...NO_AUTHORITY, status: 'unknown', reason });
function dataRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  // JSON-like data only: never evaluate getters in injected source records.
  if (Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !('value' in item))) return null;
  return value as Record<string, unknown>;
}
const timestamp = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
const cursor = (value: unknown): value is string | null => value === null ||
  (typeof value === 'string' && value.length > 0 && value.length <= 256 && /^[\x21-\x7e]+$/.test(value));

export function buildOrderDiscoveryPlan(request: unknown, plannedAt: unknown,
  limitsInput: unknown = {}): { status: 'planned'; plan: OrderDiscoveryPlan } | DiscoveryUnknown {
  const value = dataRecord(request), requestedLimits = dataRecord(limitsInput);
  if (!value || !requestedLimits || !timestamp(plannedAt) || !timestamp(value.createdAt) || value.createdAt > plannedAt ||
      (value.provider !== 'kraken' && value.provider !== 'metaapi') ||
      ![value.ownerId, value.credentialOwnerId, value.accountId].every(identifier) ||
      value.ownerId !== value.credentialOwnerId || typeof value.symbol !== 'string' ||
      !/^[A-Za-z0-9._:/-]{1,32}$/.test(value.symbol) ||
      (value.side !== 'buy' && value.side !== 'sell') || (value.type !== 'market' && value.type !== 'limit') ||
      typeof value.quantity !== 'number' || !Number.isFinite(value.quantity) || value.quantity <= 0 || value.quantity > Number.MAX_SAFE_INTEGER ||
      typeof value.clientOrderId !== 'string' ||
      !(value.provider === 'kraken' ? /^[0-9a-f]{32}$/ : /^MD_[0-9a-f]{16}$/).test(value.clientOrderId)) {
    return unknown('INVALID_DISCOVERY_REQUEST');
  }
  if (Object.keys(requestedLimits).some(key => !Object.hasOwn(DEFAULT_LIMITS, key))) return unknown('INVALID_DISCOVERY_LIMITS');
  const limits = { ...DEFAULT_LIMITS, ...requestedLimits } as DiscoveryLimits;
  for (const key of Object.keys(DEFAULT_LIMITS) as Array<keyof DiscoveryLimits>) {
    if (!Number.isSafeInteger(limits[key]) || limits[key] < (key === 'clockSkewMs' ? 0 : 1) || limits[key] > MAX_LIMITS[key]) {
      return unknown('INVALID_DISCOVERY_LIMITS');
    }
  }
  if (limits.maxPages < 2 || limits.maxRows < limits.pageSize) return unknown('INVALID_DISCOVERY_LIMITS');
  const from = Math.max(0, value.createdAt - limits.clockSkewMs);
  if (plannedAt - from > limits.maxWindowMs) return unknown('DISCOVERY_WINDOW_EXCEEDED');
  const copy: DiscoveryRequest = Object.freeze({ provider: value.provider as DiscoveryRequest['provider'],
    ownerId: value.ownerId as string, credentialOwnerId: value.credentialOwnerId as string, accountId: value.accountId as string,
    clientOrderId: value.clientOrderId, symbol: value.symbol, side: value.side as DiscoveryRequest['side'],
    type: value.type as DiscoveryRequest['type'], quantity: value.quantity, createdAt: value.createdAt });
  return { status: 'planned', plan: Object.freeze({ request: copy, plannedAt, from, to: plannedAt,
    sources: Object.freeze(['open', 'closed'] as const), limits: Object.freeze(limits) }) };
}

/** Pages are injected normalized observations, not proof of provider permissions.
 * Every page declares its queried scope/window and source, cursor, nextCursor,
 * complete, observedAt and orders. The normalizer must not invent these claims.
 * Order rows carry provider/account/owner identity and the exact immutable fields
 * of OrderDiscoveryCandidate. No fill or trade authorization is inferred.
 */
export function validateOrderDiscoveryPages(request: unknown, pages: unknown,
  timing: { plannedAt: number; now: number }, limitsInput: unknown = {}): DiscoveryResult {
  const clock = dataRecord(timing);
  if (!clock || !timestamp(clock.now) || !timestamp(clock.plannedAt)) return unknown('INVALID_DISCOVERY_CLOCK');
  const prepared = buildOrderDiscoveryPlan(request, clock.plannedAt, limitsInput);
  if (prepared.status === 'unknown') return prepared;
  const plan = prepared.plan, expected = plan.request;
  if (clock.now < plan.plannedAt || clock.now - plan.plannedAt > plan.limits.maxDurationMs) return unknown('DISCOVERY_DEADLINE_EXCEEDED');
  if (!Array.isArray(pages) || pages.length === 0) return unknown('DISCOVERY_INCOMPLETE');
  if (pages.length > plan.limits.maxPages) return unknown('DISCOVERY_PAGE_LIMIT_EXCEEDED');
  const streams = {
    open: { next: null as string | null, seen: new Set<string | null>(), complete: false },
    closed: { next: null as string | null, seen: new Set<string | null>(), complete: false },
  };
  const identities = new Map<string, string>();
  const candidates = new Map<string, OrderDiscoveryCandidate>();
  let rowCount = 0;
  for (const rawPage of pages) {
    const page = dataRecord(rawPage), scope = page && dataRecord(page.scope);
    if (!page || !scope || (page.source !== 'open' && page.source !== 'closed') ||
        !cursor(page.cursor) || !cursor(page.nextCursor) || typeof page.complete !== 'boolean' ||
        !Array.isArray(page.orders) || page.orders.length > plan.limits.pageSize) return unknown('MALFORMED_DISCOVERY_PAGE');
    if (scope.provider !== expected.provider || scope.ownerId !== expected.ownerId ||
        scope.credentialOwnerId !== expected.credentialOwnerId || scope.accountId !== expected.accountId) {
      return unknown('DISCOVERY_ACCOUNT_SCOPE_MISMATCH');
    }
    if (page.from !== plan.from || page.to !== plan.to) return unknown('DISCOVERY_WINDOW_MISMATCH');
    if (!timestamp(page.observedAt) || page.observedAt < plan.plannedAt || page.observedAt > clock.now ||
        clock.now - page.observedAt > plan.limits.maxObservationAgeMs) return unknown('DISCOVERY_OBSERVATION_NOT_FRESH');
    const stream = streams[page.source];
    if (stream.complete || page.cursor !== stream.next || stream.seen.has(page.cursor) ||
        page.complete !== (page.nextCursor === null) || (page.nextCursor !== null &&
          (page.nextCursor === page.cursor || stream.seen.has(page.nextCursor)))) return unknown('DISCOVERY_PAGINATION_INVALID');
    stream.seen.add(page.cursor);
    stream.next = page.nextCursor;
    stream.complete = page.complete;
    rowCount += page.orders.length;
    if (rowCount > plan.limits.maxRows) return unknown('DISCOVERY_ROW_LIMIT_EXCEEDED');
    for (const rawOrder of page.orders) {
      const order = dataRecord(rawOrder);
      if (!order || !identifier(order.providerOrderId) || typeof order.clientOrderId !== 'string' ||
          order.clientOrderId.length > 128 || typeof order.symbol !== 'string' ||
          !/^[A-Za-z0-9._:/-]{1,32}$/.test(order.symbol) ||
          (order.side !== 'buy' && order.side !== 'sell') || (order.type !== 'market' && order.type !== 'limit') ||
          typeof order.quantity !== 'number' || !Number.isFinite(order.quantity) || order.quantity <= 0 || order.quantity > Number.MAX_SAFE_INTEGER ||
          !timestamp(order.createdAt)) return unknown('DISCOVERY_ORDER_EVIDENCE_INCOMPLETE');
      if (order.provider !== expected.provider || order.ownerId !== expected.ownerId || order.accountId !== expected.accountId) {
        return unknown('DISCOVERY_ORDER_SCOPE_MISMATCH');
      }
      const identity = JSON.stringify([order.clientOrderId, order.symbol, order.side, order.type, order.quantity, order.createdAt]);
      const prior = identities.get(order.providerOrderId);
      if (prior !== undefined && prior !== identity) return unknown('DISCOVERY_ORDER_EVIDENCE_CONFLICT');
      identities.set(order.providerOrderId, identity);
      if (order.clientOrderId !== expected.clientOrderId) continue;
      if (order.symbol !== expected.symbol || order.side !== expected.side || order.type !== expected.type ||
          order.quantity !== expected.quantity || order.createdAt < plan.from || order.createdAt > plan.to) {
        return unknown('DISCOVERY_CANDIDATE_IDENTITY_CONFLICT');
      }
      candidates.set(order.providerOrderId, Object.freeze({
        providerOrderId: order.providerOrderId, clientOrderId: order.clientOrderId, accountId: expected.accountId,
        ownerId: expected.ownerId, provider: expected.provider, symbol: order.symbol,
        side: order.side as OrderDiscoveryCandidate['side'], type: order.type as OrderDiscoveryCandidate['type'],
        quantity: order.quantity, createdAt: order.createdAt,
      }));
    }
  }
  if (!streams.open.complete || !streams.closed.complete) return unknown('DISCOVERY_INCOMPLETE');
  if (candidates.size === 0) return unknown('DISCOVERY_NO_MATCH');
  if (candidates.size !== 1) return unknown('DISCOVERY_AMBIGUOUS');
  return { ...NO_AUTHORITY, status: 'candidate', candidate: [...candidates.values()][0],
    evidence: Object.freeze({ pages: pages.length, rows: rowCount, completedAt: clock.now }) };
}
