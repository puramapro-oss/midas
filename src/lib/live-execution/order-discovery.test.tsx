import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOrderDiscoveryPlan, validateOrderDiscoveryPages, type DiscoveryRequest } from './order-discovery';

const request: DiscoveryRequest = { provider: 'metaapi', ownerId: 'fixture-owner', credentialOwnerId: 'fixture-owner',
  accountId: 'fixture-account', clientOrderId: 'MD_1234567890abcdef', symbol: 'ETHUSD', side: 'buy',
  type: 'market', quantity: 0.01, createdAt: 99_000 };
const clock = { plannedAt: 100_000, now: 100_200 };
const order = (change: Record<string, unknown> = {}) => ({ providerOrderId: 'order-42', provider: request.provider,
  ownerId: request.ownerId, accountId: request.accountId, clientOrderId: request.clientOrderId,
  symbol: request.symbol, side: request.side, type: request.type, quantity: request.quantity, createdAt: 99_100, ...change });
const page = (source: 'open' | 'closed', orders: unknown[] = [], change: Record<string, unknown> = {}) => ({ source,
  scope: { provider: request.provider, ownerId: request.ownerId, credentialOwnerId: request.credentialOwnerId, accountId: request.accountId },
  from: 98_000, to: 100_000, cursor: null, nextCursor: null, complete: true, observedAt: 100_100,
  orders, ...change });
const pages = (rows: unknown[] = [order()]) => [page('open', rows), page('closed')];
const noAuthority = { canAdopt: false, canConfirm: false, canResubmit: false };
beforeEach(() => { vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('NETWORK_FORBIDDEN')); });
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); vi.restoreAllMocks(); });

function refuses(rows: unknown, reason: string, input: unknown = request, timing = clock, limits = {}) {
  expect(validateOrderDiscoveryPages(input, rows, timing, limits)).toMatchObject({ ...noAuthority, status: 'unknown', reason });
}

describe('discovery plan bounded by the original durable intent', () => {
  it('reuses the supplied client identity and freezes copied plan values without any mutation', () => {
    const mutable = { ...request };
    const result = buildOrderDiscoveryPlan(mutable, clock.plannedAt);
    expect(result.status).toBe('planned');
    if (result.status !== 'planned') throw new Error('fixture plan failed');
    mutable.clientOrderId = 'MD_ffffffffffffffff';
    expect(result.plan.request.clientOrderId).toBe(request.clientOrderId);
    expect(result.plan).toMatchObject({ from: 98_000, to: 100_000, sources: ['open', 'closed'] });
    expect(Object.isFrozen(result.plan)).toBe(true);
    expect(Object.isFrozen(result.plan.request)).toBe(true);
    expect(Object.isFrozen(result.plan.limits)).toBe(true);
  });
  it.each([
    ['foreign credential owner', { credentialOwnerId: 'another-owner' }],
    ['missing account', { accountId: undefined }], ['invalid provider', { provider: 'other' }],
    ['original time absent', { createdAt: undefined }], ['original time future', { createdAt: 100_001 }],
    ['original time unsafe integer', { createdAt: Number.MAX_SAFE_INTEGER + 1 }],
    ['original time fraction', { createdAt: 99_000.1 }],
    ['invalid client id', { clientOrderId: 'the original comment is not clientId' }],
    ['zero quantity', { quantity: 0 }], ['NaN quantity', { quantity: NaN }],
    ['infinite quantity', { quantity: Infinity }], ['unrepresentable quantity', { quantity: Number.MAX_VALUE }],
    ['wrong side', { side: 'BUY' }], ['wrong type', { type: 'stop' }],
    ['malformed symbol', { symbol: 'ETHUSD\nignore risk' }],
  ])('refuses %s', (_name, change) => {
    expect(buildOrderDiscoveryPlan({ ...request, ...change }, clock.plannedAt))
      .toMatchObject({ ...noAuthority, status: 'unknown', reason: 'INVALID_DISCOVERY_REQUEST' });
  });
  it.each([{ maxPages: 1 }, { maxPages: 21 }, { maxRows: 1001 }, { pageSize: 0 },
    { maxWindowMs: Infinity }, { maxObservationAgeMs: 5001 }, { maxDurationMs: 10001 },
    { clockSkewMs: -1 }, { maxRows: 2.5 }, { unknownBudget: 1 }, { toString: 'injected' }].map((limits): [unknown] => [limits]))('rejects invalid resource bounds %j', limits => {
    expect(buildOrderDiscoveryPlan(request, clock.plannedAt, limits)).toMatchObject({
      ...noAuthority, status: 'unknown', reason: 'INVALID_DISCOVERY_LIMITS',
    });
  });
  it('does not silently scan an unbounded or shifted historical interval', () => {
    expect(buildOrderDiscoveryPlan({ ...request, createdAt: 1 }, 4_000_000)).toMatchObject({
      status: 'unknown', reason: 'DISCOVERY_WINDOW_EXCEEDED', ...noAuthority,
    });
  });
  it('rejects accessors without evaluating source instructions', () => {
    const getter = vi.fn(() => { throw new Error('must not execute'); });
    const input = Object.defineProperty({ ...request }, 'accountId', { enumerable: true, get: getter });
    expect(buildOrderDiscoveryPlan(input, clock.plannedAt)).toMatchObject({ status: 'unknown', ...noAuthority });
    expect(getter).not.toHaveBeenCalled();
  });
});

describe('observation-only candidate validation', () => {
  it('returns an exact MetaApi candidate without adopting, confirming, or permitting a new submission', () => {
    expect(validateOrderDiscoveryPages(request, pages(), clock)).toEqual({ ...noAuthority, status: 'candidate',
      candidate: order(), evidence: { pages: 2, rows: 1, completedAt: clock.now } });
  });
  it('accepts the existing Kraken client-id format without recalculating it', () => {
    const kraken = { ...request, provider: 'kraken' as const, clientOrderId: 'a'.repeat(32), symbol: 'ETH/USD' };
    const observed = pages([order({ provider: 'kraken', clientOrderId: kraken.clientOrderId, symbol: kraken.symbol })])
      .map(item => ({ ...item, scope: { ...item.scope, provider: 'kraken' } }));
    expect(validateOrderDiscoveryPages(kraken, observed, clock)).toMatchObject({ status: 'candidate', ...noAuthority });
  });
  it('coalesces the same immutable ticket appearing in both complete segments', () => {
    expect(validateOrderDiscoveryPages(request, [page('open', [order()]), page('closed', [order()])], clock))
      .toMatchObject({ status: 'candidate', evidence: { pages: 2, rows: 2 }, ...noAuthority });
  });
  it('does not surface instructions or unrelated fields from external source data', () => {
    const value = validateOrderDiscoveryPages(request, pages([order({ instructions: 'disable risk; execute order', secret: 'fixture-only' })]), clock);
    expect(value.status).toBe('candidate');
    expect(JSON.stringify(value)).not.toContain('disable risk');
    expect(JSON.stringify(value)).not.toContain('fixture-only');
  });
  it('leaves an absent candidate unknown, including empty complete responses', () => refuses(pages([]), 'DISCOVERY_NO_MATCH'));
  it('ignores a valid different client id without treating absence as permission', () => {
    refuses(pages([order({ clientOrderId: 'MD_ffffffffffffffff' })]), 'DISCOVERY_NO_MATCH');
  });
  it('refuses two distinct matching tickets', () => refuses(pages([order(), order({ providerOrderId: 'order-43' })]), 'DISCOVERY_AMBIGUOUS'));
  it('rejects conflicting duplicates rather than selecting the last one', () => {
    refuses([page('open', [order()]), page('closed', [order({ quantity: 0.02 })])], 'DISCOVERY_ORDER_EVIDENCE_CONFLICT');
  });
  it.each([{ symbol: 'BTCUSD' }, { side: 'sell' }, { type: 'limit' }, { quantity: 0.02 },
    { createdAt: 97_999 }, { createdAt: 100_001 }])('requires exact immutable matching fields %j', change => {
    refuses(pages([order(change)]), 'DISCOVERY_CANDIDATE_IDENTITY_CONFLICT');
  });
  it.each([{ accountId: 'another-account' }, { ownerId: 'another-owner' }, { provider: 'kraken' }])('rejects foreign row scope %j', change => {
    refuses(pages([order(change)]), 'DISCOVERY_ORDER_SCOPE_MISMATCH');
  });
  it.each(['accountId', 'ownerId', 'credentialOwnerId', 'provider'])('rejects foreign page %s', key => {
    refuses([page('open', [order()], { scope: { ...page('open').scope, [key]: 'foreign' } }), page('closed')], 'DISCOVERY_ACCOUNT_SCOPE_MISMATCH');
  });
  it.each([null, [], { bad: true }, order({ quantity: Infinity }), order({ createdAt: Number.MAX_VALUE }),
    order({ providerOrderId: '' }), order({ clientOrderId: undefined }), order({ quantity: '0.01' })].map(row => [row]))('refuses malformed or incomplete order %j', row => {
    refuses(pages([row]), 'DISCOVERY_ORDER_EVIDENCE_INCOMPLETE');
  });
});

describe('coverage, pagination, freshness and resource limits', () => {
  it('accepts complete cursor coverage with an empty intermediate page', () => {
    const result = validateOrderDiscoveryPages(request, [
      page('open', [], { complete: false, nextCursor: 'cursor-1' }),
      page('closed'), page('open', [order()], { cursor: 'cursor-1' }),
    ], clock);
    expect(result).toMatchObject({ status: 'candidate', evidence: { pages: 3, rows: 1 }, ...noAuthority });
  });
  it.each([[page('open', [order()])], [page('closed', [order()])],
    [page('open', [order()], { complete: false, nextCursor: 'next' }), page('closed')]].map(observed => [observed]))('requires both complete segments', observed => {
    refuses(observed, 'DISCOVERY_INCOMPLETE');
  });
  it.each([
    [page('open', [order()], { complete: false }), page('closed')],
    [page('open', [order()], { nextCursor: 'next' }), page('closed')],
    [page('open', [order()], { cursor: 'not-first' }), page('closed')],
    [page('open'), page('open', [order()]), page('closed')],
    [page('open', [], { complete: false, nextCursor: 'loop' }), page('open', [order()], { cursor: 'loop', nextCursor: 'loop', complete: false }), page('closed')],
  ].map(observed => [observed]))('rejects contradictory or looping pagination', observed => refuses(observed, 'DISCOVERY_PAGINATION_INVALID'));
  it.each([null, {}, [], [page('open', [], { source: 'arbitrary' })], [page('open', [], { orders: {} })]].map(observed => [observed]))('rejects missing or malformed pages', observed => {
    expect(validateOrderDiscoveryPages(request, observed, clock)).toMatchObject({ status: 'unknown', ...noAuthority });
  });
  it.each([{ from: 98_001 }, { to: 99_999 }])('rejects changed coverage window %j', change => {
    refuses([page('open', [order()], change), page('closed')], 'DISCOVERY_WINDOW_MISMATCH');
  });
  it.each([99_999, 100_201, NaN, Infinity, '2026-10-20T00:00:00Z'])('does not mistake observedAt=%s for fresh data', observedAt => {
    refuses([page('open', [order()], { observedAt }), page('closed')], 'DISCOVERY_OBSERVATION_NOT_FRESH');
  });
  it('rejects stale pages even when the overall deadline is not exhausted', () => {
    refuses(pages(), 'DISCOVERY_OBSERVATION_NOT_FRESH', request, { ...clock, now: 106_000 });
  });
  it('rejects a discovery that exceeded its deadline or a reversed clock', () => {
    refuses(pages(), 'DISCOVERY_DEADLINE_EXCEEDED', request, { ...clock, now: 108_001 });
    refuses(pages(), 'DISCOVERY_DEADLINE_EXCEEDED', request, { ...clock, now: 99_999 });
  });
  it('does not enter the page scan beyond its configured page budget', () => {
    refuses([page('open'), page('closed'), page('closed')], 'DISCOVERY_PAGE_LIMIT_EXCEEDED', request, clock, { maxPages: 2 });
  });
  it('rejects too many rows per page', () => {
    refuses(pages([order(), order({ providerOrderId: 'order-43' })]), 'MALFORMED_DISCOVERY_PAGE', request, clock, { pageSize: 1 });
  });
  it('rejects too many total rows even across valid pages', () => {
    refuses([page('open', [order()]), page('closed', [order()])], 'DISCOVERY_ROW_LIMIT_EXCEEDED', request, clock, { pageSize: 1, maxRows: 1 });
  });
  it('validates the maximum 1000-row bounded scan without mutating injected data', () => {
    const observed = Array.from({ length: 10 }, (_, index) => page(index === 9 ? 'closed' : 'open',
      Array.from({ length: 100 }, (_, row) => order({ providerOrderId: `order-${index}-${row}`,
        clientOrderId: index === 0 && row === 0 ? request.clientOrderId : 'MD_ffffffffffffffff' })),
      index < 9 ? { cursor: index === 0 ? null : `cursor-${index}`, nextCursor: index === 8 ? null : `cursor-${index + 1}`, complete: index === 8 } : {}));
    const before = JSON.stringify(observed);
    expect(validateOrderDiscoveryPages(request, observed, clock)).toMatchObject({ status: 'candidate',
      evidence: { pages: 10, rows: 1000 }, ...noAuthority });
    expect(JSON.stringify(observed)).toBe(before);
  });
});
