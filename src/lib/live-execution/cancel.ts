import { resolveLiveExecutionAuthority } from './authority';
import { createServiceClient } from '@/lib/supabase/server';
import { liveAdmissionRejection, liveIntentSchema } from './service';
import { loadServerLiveAdmission } from './server-admission';
import { persistObservation } from './engine';
import { accountLedgerKey } from './account-scope';
import type { ExecutionResult, LiveExecutionRecord, ProviderReceipt } from './types';

function rejected(reason: string): ExecutionResult { return { state: 'rejected', replayed: false, reason }; }

export async function cancelAuthorizedLiveIntent(ownerId: string, durableKey: string,
  environment: Readonly<Record<string, string | undefined>> = process.env): Promise<ExecutionResult> {
  const authority = resolveLiveExecutionAuthority(environment);
  if (!authority.allowed) return rejected(authority.reason);
  const midas = createServiceClient().schema('midas');
  const { data, error } = await midas.from('live_execution_intents').select('intent,provider,broker_connection_id,state,provider_order_id,receipt,updated_at')
    .eq('durable_key', durableKey).eq('user_id', ownerId).maybeSingle();
  if (error || !data) return rejected('LIVE_INTENT_NOT_FOUND');
  const stored = data.intent as Record<string, unknown> | null;
  const { ownerId: storedOwner, credentialOwnerId, ...request } = stored ?? {};
  const parsed = liveIntentSchema.safeParse(request);
  if (!parsed.success || storedOwner !== ownerId || credentialOwnerId !== ownerId || parsed.data.provider !== data.provider) {
    return rejected('INVALID_STORED_LIVE_INTENT');
  }
  const intent = { ...parsed.data, ownerId, credentialOwnerId: ownerId };
  if (accountLedgerKey(intent) !== durableKey || !Number.isFinite(Date.parse(data.updated_at))) {
    return rejected('INVALID_STORED_LIVE_INTENT');
  }
  if (parsed.data.provider === 'metaapi') return rejected('METAAPI_OPERATIONAL_PATH_RETIRED');
  const admission = await loadServerLiveAdmission(ownerId, parsed.data, 'cancel').catch(() => null);
  if (!admission) return rejected('LIVE_ADMISSION_UNAVAILABLE');
  try {
    const admissionFailure = liveAdmissionRejection(admission, ownerId, parsed.data.provider, environment);
    if (admissionFailure) return rejected(admissionFailure);
    if (data.broker_connection_id === undefined || data.broker_connection_id !== admission.brokerConnectionId) {
      return rejected('CANCELLATION_CONNECTION_MISMATCH');
    }
    if (admission.risk.tradingPermission !== 'enabled' || admission.risk.withdrawalsEnabled !== false) {
      return rejected('UNSAFE_PROVIDER_PERMISSIONS');
    }
    if (!admission.adapter.cancel) return rejected('CANCELLATION_UNSUPPORTED');
    const record: LiveExecutionRecord = { intent,
      state: data.state as LiveExecutionRecord['state'], providerOrderId: data.provider_order_id ?? undefined,
      receipt: data.receipt as ProviderReceipt | undefined, updatedAt: Date.parse(data.updated_at) };
    if (['confirmed', 'rejected', 'canceled'].includes(record.state)) return { state: record.state, receipt: record.receipt, replayed: true };
    if (!record.providerOrderId && !record.receipt?.providerOrderId) return rejected('PROVIDER_ORDER_ID_UNRESOLVED');
    const opening = parsed.data.operation === 'open';
    if (opening) {
      if (!admission.adapter.observeOpeningCancellation) return rejected('KRAKEN_OPEN_ENTRY_NOT_PROVEN');
      const observation = await admission.adapter.observeOpeningCancellation(record).catch(() => undefined);
      if (!observation) return rejected('KRAKEN_OPEN_ENTRY_NOT_PROVEN');
      if (['filled', 'canceled', 'rejected'].includes(observation.status)) {
        const result = await persistObservation(admission.ledger, durableKey, observation, intent.quantity, record);
        return { ...result, replayed: true };
      }
      if (observation.status !== 'open' && observation.status !== 'partially_filled') {
        return rejected('KRAKEN_OPEN_ENTRY_NOT_PROVEN');
      }
    }
    const halted = await admission.beforeDispatch?.().catch(() => undefined);
    if (admission.beforeDispatch && halted === undefined) return rejected('LIVE_ADMISSION_CHANGED');
    const currentAuthority = resolveLiveExecutionAuthority(environment);
    if (!currentAuthority.allowed || currentAuthority.approvalRef !== authority.approvalRef ||
        liveAdmissionRejection(admission, ownerId, parsed.data.provider, environment)) return rejected('LIVE_ADMISSION_CHANGED');
    if ((halted ?? (admission.risk.killSwitch !== 'clear' || admission.risk.userEmergencyStop)) && !opening) {
      return rejected('CANCELLATION_CANNOT_REMOVE_PROTECTION');
    }
    const receipt = await admission.adapter.cancel(record);
    return await persistObservation(admission.ledger, durableKey, receipt, record.intent.quantity, record);
  } catch {
    await admission.ledger.mark(durableKey, 'unknown').catch(() => undefined);
    return { state: 'unknown', replayed: false, reason: 'CANCELLATION_OUTCOME_UNKNOWN' };
  }
  finally { await admission.close?.().catch(() => undefined); }
}
