import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeFileSync } from 'node:fs';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  profileEq: vi.fn(),
  customerCreate: vi.fn(),
  checkoutCreate: vi.fn(),
  network: vi.fn(),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [], get: () => undefined, set: vi.fn() }),
}));
vi.mock('@/lib/supabase/request-client', () => ({
  createReadOnlyServerClient: () => ({
    auth: { getUser: mocks.getUser },
    from: mocks.from,
  }),
}));
vi.mock('@/lib/stripe/helpers', () => ({ getAdminSupabase: () => ({ rpc: mocks.rpc }) }));
vi.mock('@/lib/stripe/plans', () => ({
  PLANS: {
    pro: { priceId: { monthly: 'price_pro_month', yearly: 'price_pro_year' } },
    ultra: { priceId: { monthly: 'price_ultra_month', yearly: 'price_ultra_year' } },
  },
}));
vi.mock('stripe', () => ({
  default: class {
    customers = { create: mocks.customerCreate };
    checkout = { sessions: { create: mocks.checkoutCreate } };
  },
}));

import { POST as candidatePost } from './pending-checkout/src/app/api/stripe/checkout/route.ts.txt';
import { POST as previousPost } from './checkout-previous-route.ts.txt';

const requestId = '0fca7502-bb33-4a30-a29f-c75148dbad1b';
const defaultPayload = { plan: 'pro', period: 'monthly', idempotencyKey: requestId };

function request(payload = defaultPayload) {
  return new Request('https://midas-checkout.invalid/api/stripe/checkout', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://midas-checkout.invalid');
  mocks.network.mockImplementation(() => { throw new Error('NETWORK_FORBIDDEN'); });
  vi.stubGlobal('fetch', mocks.network);
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'fixture-user-a' } } });
  mocks.rpc.mockResolvedValue({ data: true, error: null });
  mocks.profileEq.mockImplementation((_field, id) => ({
    single: async () => ({
      data: { id, stripe_customer_id: `fixture-customer-${id}`, referral_code: null },
      error: null,
    }),
  }));
  mocks.from.mockReturnValue({ select: () => ({ eq: mocks.profileEq }) });
  const sessions = new Map();
  mocks.checkoutCreate.mockImplementation((_params, options) => {
    let session = sessions.get(options.idempotencyKey);
    if (!session) {
      session = { url: `https://stripe-fixture.invalid/session-${sessions.size + 1}` };
      sessions.set(options.idempotencyKey, session);
    }
    return Promise.resolve(session);
  });
});

afterEach(() => {
  expect(mocks.network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('authenticates before reading storage or creating a checkout', async () => {
  mocks.getUser.mockResolvedValue({ data: { user: null } });
  const response = await candidatePost(request());
  expect(response.status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.from).not.toHaveBeenCalled();
  expect(mocks.customerCreate).not.toHaveBeenCalled();
  expect(mocks.checkoutCreate).not.toHaveBeenCalled();
});

it.each([
  { plan: 'pro', period: 'monthly' },
  { ...defaultPayload, idempotencyKey: 'not-a-uuid' },
  { ...defaultPayload, plan: 'owner-unlimited' },
  { ...defaultPayload, period: 'forever' },
])('fails closed before provider effects for invalid payload %j', async (payload) => {
  const response = await candidatePost(request(payload));
  expect(response.status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.checkoutCreate).not.toHaveBeenCalled();
  expect(mocks.customerCreate).not.toHaveBeenCalled();
});

it('preserves the provider idempotency key for an exact retry', async () => {
  const first = await candidatePost(request());
  const retry = await candidatePost(request());
  expect([first.status, retry.status]).toEqual([200, 200]);
  expect(await first.json()).toEqual(await retry.json());
  expect(mocks.checkoutCreate).toHaveBeenCalledTimes(2);
  const keys = mocks.checkoutCreate.mock.calls.map((call) => call[1].idempotencyKey);
  expect(keys[0]).toMatch(/^midas-checkout-[a-f0-9]{64}$/);
  expect(keys[0]).toBe(keys[1]);
  expect(mocks.customerCreate).not.toHaveBeenCalled();
});

it('takes identity from the session and separates two users sharing an intent UUID', async () => {
  const first = await candidatePost(request({ ...defaultPayload, user_id: 'fixture-victim' }));
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'fixture-user-b' } } });
  const second = await candidatePost(request({ ...defaultPayload, user_id: 'fixture-victim' }));
  expect([first.status, second.status]).toEqual([200, 200]);
  expect(mocks.profileEq.mock.calls).toEqual([
    ['id', 'fixture-user-a'], ['id', 'fixture-user-b'],
  ]);
  const [a, b] = mocks.checkoutCreate.mock.calls;
  expect(a[0].metadata.user_id).toBe('fixture-user-a');
  expect(b[0].metadata.user_id).toBe('fixture-user-b');
  expect(a[0].customer).toBe('fixture-customer-fixture-user-a');
  expect(b[0].customer).toBe('fixture-customer-fixture-user-b');
  expect(a[1].idempotencyKey).not.toBe(b[1].idempotencyKey);
});

it('separates plan and period payloads while selecting prices server-side', async () => {
  const payloads = [
    defaultPayload,
    { ...defaultPayload, plan: 'ultra' },
    { ...defaultPayload, period: 'yearly' },
  ];
  for (const payload of payloads) {
    const response = await candidatePost(request({ ...payload, price: 'price_attacker' }));
    expect(response.status).toBe(200);
  }
  const calls = mocks.checkoutCreate.mock.calls;
  expect(new Set(calls.map((call) => call[1].idempotencyKey)).size).toBe(3);
  expect(calls.map((call) => call[0].line_items[0].price)).toEqual([
    'price_pro_month', 'price_ultra_month', 'price_pro_year',
  ]);
});

it('keeps the same intent key after a provider error without returning private details', async () => {
  mocks.checkoutCreate.mockRejectedValueOnce(new Error('SYNTHETIC_PROVIDER_PRIVATE_DETAIL'));
  const failed = await candidatePost(request());
  expect(failed.status).toBe(500);
  expect(await failed.json()).toEqual({ error: 'Erreur interne' });
  const retry = await candidatePost(request());
  expect(retry.status).toBe(200);
  expect(mocks.checkoutCreate.mock.calls[0][1].idempotencyKey)
    .toBe(mocks.checkoutCreate.mock.calls[1][1].idempotencyKey);
});

it('proves cross-release rollback does not preserve the same provider intent key', async () => {
  const next = await candidatePost(request());
  const rolledBack = await previousPost(request());
  const nextBody = await next.json();
  const previousBody = await rolledBack.json();
  expect([next.status, rolledBack.status]).toEqual([200, 200]);
  const [nextCall, previousCall] = mocks.checkoutCreate.mock.calls;
  expect(previousCall[1].idempotencyKey).toBe(requestId);
  expect(nextCall[1].idempotencyKey).not.toBe(previousCall[1].idempotencyKey);
  expect(nextBody.url).not.toBe(previousBody.url);
  writeFileSync(new URL('./checkout-rollback-reproduction.json', import.meta.url), JSON.stringify({
    simulation: true,
    request_uuid: requestId,
    next_key: nextCall[1].idempotencyKey,
    previous_key: previousCall[1].idempotencyKey,
    next_response: nextBody,
    previous_response: previousBody,
    rollback_same_intent: 'FAIL',
    external_network_calls: mocks.network.mock.calls.length,
  }, null, 2) + '\n');
});
