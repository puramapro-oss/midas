import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import MidasModesPanel from '@/components/ai/MidasModesPanel';
import { loadMidasModesView } from '@/lib/ai/midas-modes-server';

export const dynamic = 'force-dynamic';

export default async function MidasModesPage() {
  const client = await createClient();
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) redirect('/login?next=%2Fdashboard%2Fmodes');
  return <MidasModesPanel view={await loadMidasModesView(user.id)} />;
}
