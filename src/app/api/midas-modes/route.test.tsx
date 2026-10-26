import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ id: 'owner-a' as string | null, error: false, throws: false }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => {
  if (state.throws) throw new Error('private backend response');
  return { auth: { getUser: async () => ({ data: { user: state.id ? { id: state.id } : null }, error: state.error }) } };
} }));
import { GET } from './route';

beforeEach(() => { state.id = 'owner-a'; state.error = false; state.throws = false; });
it('requires a verified session and prevents shared caching', async () => {
  state.id = null;
  const response = await GET();
  expect(response.status).toBe(401);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vary')).toBe('Cookie');
});
it('fails closed even if an auth error accompanies a user object', async () => {
  state.error = true; expect((await GET()).status).toBe(401);
});
it('provides only a bounded read-only contract, without leaking owner data or model claims', async () => {
  const a = await (await GET()).json(); state.id = 'owner-b'; const b = await (await GET()).json();
  expect(a).toEqual(b); expect(a.modes).toHaveLength(3); expect(a.orderAuthority).toBe(false);
  expect(JSON.stringify(a)).not.toMatch(/owner-a|owner-b|private/);
  for (const mode of a.modes) expect(mode.receipt).toMatchObject({ status: 'unavailable', rows: [], completionVerified: false });
});
it('does not disclose private backend errors', async () => {
  state.throws = true; const response = await GET();
  expect(response.status).toBe(503); expect(await response.json()).toEqual({ error: 'MODE_CONTRACT_UNAVAILABLE' });
});
