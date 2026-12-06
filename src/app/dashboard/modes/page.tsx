import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import MidasModesPanel from '@/components/ai/MidasModesPanel';
import { buildMidasModesView } from '@/lib/ai/midas-mode-adapters';
import { loadMidasModesView } from '@/lib/ai/midas-modes-server';

export const dynamic = 'force-dynamic';

export default async function MidasModesPage() {
  const client = await createClient();
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) redirect('/login?next=%2Fdashboard%2Fmodes');
  let view;
  try { view = await loadMidasModesView(user.id); }
  catch { view = buildMidasModesView(null, [], { state: 'unavailable', errorCode: 'MODE_VIEW_READ_FAILED', observedAt: null }); }
  return <MidasModesPanel view={view} />;
}
