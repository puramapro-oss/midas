import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ user: vi.fn(), from: vi.fn(), select: vi.fn(), eq: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: mocks.user } }) }));
vi.mock('@/lib/legal/db', () => ({ getLegalServiceClient: () => ({ from: mocks.from }) }));
import { GET } from './route';

beforeEach(() => {
  vi.clearAllMocks(); mocks.user.mockResolvedValue({ data: { user: { id: 'owner-a' } }, error: null });
  mocks.from.mockReturnValue({ select: mocks.select }); mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockResolvedValue({ data: [{ doc_type: 'cgu', version: '1.0' }, { doc_type: 'cgv', version: 'old' }], error: null });
});
it('returns only missing current versions and scopes the service query to the authenticated user', async () => {
  const response = await GET(); expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ pendingDocs: ['cgv', 'confidentialite'] });
  expect(mocks.eq).toHaveBeenCalledWith('user_id', 'owner-a');
  expect(response.headers.get('cache-control')).toContain('no-store');
});
it('rejects anonymous access before using service privileges', async () => {
  mocks.user.mockResolvedValue({ data: { user: null }, error: null });
  expect((await GET()).status).toBe(401); expect(mocks.from).not.toHaveBeenCalled();
});
it('fails closed on database failure', async () => {
  mocks.eq.mockResolvedValue({ data: null, error: { code: 'FAIL' } });
  expect((await GET()).status).toBe(503);
});
