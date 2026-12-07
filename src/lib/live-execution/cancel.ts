import { resolveLiveExecutionAuthority } from './authority';
import { createServiceClient } from '@/lib/supabase/server';
import { liveAdmissionRejection, liveIntentSchema } from './service';
import { loadServerLiveAdmission } from './server-admission';
import { persistObservation } from './engine';
import type { ExecutionResult, LiveExecutionRecord, ProviderReceipt } from './types';

export async function cancelAuthorizedLiveIntent(ownerId: string, durableKey: string,
  environment: Readonly<Record<string, string | undefined>> = process.env): Promise<ExecutionResult> {
  const authority = resolveLiveExecutionAuthority(environment);
  if (!authority.allowed) return { state: 'rejected', replayed: false, reason: authority.reason };
  const midas = createServiceClient().schema('midas');
  const { data, error } = await midas.from('live_execution_intents').select('intent,state,provider_order_id,receipt,updated_at')
    .eq('durable_key', durableKey).eq('user_id', ownerId).maybeSingle();
  if (error || !data) return { state: 'rejected', replayed: false, reason: 'LIVE_INTENT_NOT_FOUND' };
  const stored = data.intent as Record<string, unknown>;
  const { ownerId: _owner, credentialOwnerId: _credentialOwner, ...request } = stored;
  const parsed = liveIntentSchema.safeParse(request);
  if (!parsed.success) return { state: 'rejected', replayed: false, reason: 'INVALID_STORED_LIVE_INTENT' };
  if (parsed.data.provider === 'metaapi') return { state: 'rejected', replayed: false, reason: 'METAAPI_OPERATIONAL_PATH_RETIRED' };
  const admission = await loadServerLiveAdmission(ownerId, parsed.data, 'cancel');
  try {
    const admissionFailure = liveAdmissionRejection(admission, ownerId, parsed.data.provider, environment);
    if (admissionFailure) return { state: 'rejected', replayed: false, reason: admissionFailure };
    if (!admission.adapter.cancel) return { state: 'rejected', replayed: false, reason: 'CANCELLATION_UNSUPPORTED' };
    const record: LiveExecutionRecord = { intent: stored as unknown as LiveExecutionRecord['intent'],
      state: data.state as LiveExecutionRecord['state'], providerOrderId: data.provider_order_id ?? undefined,
      receipt: data.receipt as ProviderReceipt | undefined, updatedAt: Date.parse(data.updated_at) };
    if (['confirmed', 'rejected', 'canceled'].includes(record.state)) return { state: record.state, receipt: record.receipt, replayed: true };
    const receipt = await admission.adapter.cancel(record);
    return await persistObservation(admission.ledger, durableKey, receipt, record.intent.quantity, record);
  } catch {
    await admission.ledger.mark(durableKey, 'unknown').catch(() => undefined);
    return { state: 'unknown', replayed: false, reason: 'CANCELLATION_OUTCOME_UNKNOWN' };
  }
  finally { await admission.close?.().catch(() => undefined); }
}
