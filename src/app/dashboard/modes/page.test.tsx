import { beforeEach, expect, it, vi } from 'vitest';
import { buildMidasModesView } from '@/lib/ai/midas-mode-adapters';

const state = vi.hoisted(() => ({ user: 'owner-a' as string | null, authError: false, readError: false, owners: [] as string[] }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: state.authError }) },
}) }));
vi.mock('@/lib/ai/midas-modes-server', () => ({ loadMidasModesView: async (owner: string) => {
  state.owners.push(owner);
  if (state.readError) throw new Error('PRIVATE_DATABASE_BODY');
  return buildMidasModesView(null);
} }));
import MidasModesPage from './page';

beforeEach(() => { state.user = 'owner-a'; state.authError = false; state.readError = false; state.owners = []; });
it('uses the authenticated owner for the server observation read', async () => {
  const result = await MidasModesPage();
  expect(state.owners).toEqual(['owner-a']);
  expect(result.props.view.orderAuthority).toBe(false);
});
it.each(['absent', 'error'])('redirects before observation access when auth is %s', async kind => {
  if (kind === 'absent') state.user = null;
  else state.authError = true;
  await expect(MidasModesPage()).rejects.toThrow('REDIRECT:/login?next=%2Fdashboard%2Fmodes');
  expect(state.owners).toEqual([]);
});
it('renders a bounded unavailable view after a server read failure', async () => {
  state.readError = true;
  const result = await MidasModesPage();
  expect(result.props.view.connection).toEqual({ state: 'unavailable', errorCode: 'MODE_VIEW_READ_FAILED', observedAt: null });
  expect(JSON.stringify(result.props.view)).not.toContain('PRIVATE_DATABASE_BODY');
  expect(result.props.view.modes.every((mode: { receipt: { rows: unknown[] } }) => mode.receipt.rows.length === 0)).toBe(true);
});
