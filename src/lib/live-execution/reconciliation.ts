import { resolveLiveExecutionAuthority } from './authority';
import { executeAuthorizedLiveIntent } from './service';
import { loadServerLiveAdmission } from './server-admission';
import { createServiceClient } from '@/lib/supabase/server';

export async function reconcilePendingLiveIntents(environment: Readonly<Record<string, string | undefined>> = process.env) {
  const authority = resolveLiveExecutionAuthority(environment);
  if (!authority.allowed) return { enabled: false, reason: authority.reason, processed: 0, unknown: 0 };
  const midas = createServiceClient().schema('midas');
  const { data, error } = await midas.from('live_execution_intents').select('user_id,intent')
    .in('state', ['prepared', 'submitted', 'unknown']).order('updated_at', { ascending: true }).limit(25);
  if (error) throw new Error('LIVE_RECONCILIATION_LEDGER_UNAVAILABLE');
  let unknown = 0;
  for (const row of data ?? []) {
    const intent = row.intent as Record<string, unknown>;
    const { ownerId: _owner, credentialOwnerId: _credentialOwner, ...request } = intent;
    const result = await executeAuthorizedLiveIntent({ ownerId: String(row.user_id), request, environment,
      dependencies: { loadAdmission: loadServerLiveAdmission } });
    if (result.state === 'unknown') unknown += 1;
  }
  return { enabled: true, processed: data?.length ?? 0, unknown };
}
