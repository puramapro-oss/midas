import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), create: vi.fn(), from: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock('@/lib/supabase/request-client', () => ({ createReadOnlyServerClient: () => ({ auth: { getUser: mocks.getUser }, from: mocks.from }) }));
vi.mock('@/lib/stripe/helpers', () => ({ getAdminSupabase: () => ({ rpc: mocks.rpc }) }));
vi.mock('@/lib/stripe/plans', () => ({ PLANS: { pro: { priceId: { monthly: 'price_fixture' } } } }));
vi.mock('stripe', () => ({ default: class { customers = { create: mocks.create }; checkout = { sessions: { create: mocks.create } }; } }));
import { POST } from './route';
beforeEach(() => { vi.clearAllMocks(); mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-fixture' } } }); });
it('returns 503 before creating a customer or a payment when billing storage is missing', async () => {
  mocks.rpc.mockResolvedValue({ data: false, error: null });
  const response = await POST(new Request('https://midas.example/api/stripe/checkout', { method: 'POST',
    body: JSON.stringify({ plan: 'pro', period: 'monthly', idempotencyKey: '0fca7502-bb33-4a30-a29f-c75148dbad1b' }) }));
  expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ code: 'BILLING_STORAGE_UNAVAILABLE' });
  expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.from).not.toHaveBeenCalled();
});
it('does not probe internal billing storage for an anonymous user', async () => {
  mocks.getUser.mockResolvedValue({ data: { user: null } });
  const response = await POST(new Request('https://midas.example/api/stripe/checkout', { method: 'POST' }));
  expect(response.status).toBe(401); expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled();
});
