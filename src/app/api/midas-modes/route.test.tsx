import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ id: 'owner-a' as string | null, error: false, throws: false }));
const loader = vi.hoisted(() => ({ owners: [] as string[], throws: false }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => {
  if (state.throws) throw new Error('private backend response');
  return { auth: { getUser: async () => ({ data: { user: state.id ? { id: state.id } : null }, error: state.error }) } };
} }));
vi.mock('@/lib/ai/midas-modes-server', () => ({ loadMidasModesView: async (owner: string) => {
  loader.owners.push(owner); if (loader.throws) throw new Error('PRIVATE_DB_ERROR');
  return { version: 'midas.modes-view/1', orderAuthority: false,
    connection: { state: 'unavailable', errorCode: null, observedAt: null },
    parameters: { maxAgeMs: 900000, maxObservations: 8, readOnly: true }, history: [],
    modes: ['autonomous','jev-grok-crypto','multi-ai-comparative'].map(id => ({ id, label: id,
      receipt: { status: 'unavailable', rows: [], completionVerified: false }, market: null, missing: [] })) };
} }));
import { GET } from './route';

beforeEach(() => { state.id = 'owner-a'; state.error = false; state.throws = false; loader.throws = false; loader.owners = []; });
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
it('derives the owner only from each authenticated session and returns a bounded read-only contract', async () => {
  const a = await (await GET()).json(); state.id = 'owner-b'; const b = await (await GET()).json();
  expect(a).toEqual(b); expect(loader.owners).toEqual(['owner-a', 'owner-b']); expect(a.modes).toHaveLength(3); expect(a.orderAuthority).toBe(false);
  expect(JSON.stringify(a)).not.toMatch(/owner-a|owner-b|private/i);
  for (const mode of a.modes) expect(mode.receipt).toMatchObject({ status: 'unavailable', rows: [], completionVerified: false });
});
it('does not disclose private backend errors', async () => {
  loader.throws = true; const response = await GET();
  expect(response.status).toBe(503); expect(await response.json()).toEqual({ error: 'MODE_CONTRACT_UNAVAILABLE' });
});
