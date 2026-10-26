import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import MidasModesPanel from '@/components/ai/MidasModesPanel';
import { buildMidasModesView } from '@/lib/ai/midas-mode-adapters';

export const dynamic = 'force-dynamic';

export default async function MidasModesPage() {
  const client = await createClient();
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) redirect('/login?next=%2Fdashboard%2Fmodes');
  // The existing ai_memory summary lacks per-model input hashes and owner-bound
  // observations. It cannot be promoted to comparable evidence or invented here.
  return <MidasModesPanel view={buildMidasModesView(null)} />;
}
