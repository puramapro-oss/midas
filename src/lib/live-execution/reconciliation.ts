import { resolveLiveExecutionAuthority } from './authority';
import { liveIntentSchema } from './service';
import { persistObservation } from './engine';
import { loadReadOnlyReconciliation, type OrderObserver } from './read-only-reconciliation';
import { PostgresLiveExecutionLedger } from './postgres-ledger';
import type { LiveExecutionRecord } from './types';
import { createServiceClient } from '@/lib/supabase/server';

// OVH runs one application process. Keep its read-only jobs serialized even if
// the polling worker disconnects. This is not a distributed execution lock.
let observing = false;
const OBSERVATION_BATCH_BUDGET_MS = 8000;

export async function reconcilePendingLiveIntents(environment: Readonly<Record<string, string | undefined>> = process.env) {
  const authority = resolveLiveExecutionAuthority(environment);
  if (observing) return { enabled: authority.allowed, mode: 'observation_only',
    reason: authority.allowed ? null : authority.reason, busy: true, processed: 0, deferred: 0, unknown: 0, unresolvedWithoutProviderId: null };
  observing = true;
  try { return await observePendingLiveIntents(environment); }
  finally { observing = false; }
}

async function observePendingLiveIntents(environment: Readonly<Record<string, string | undefined>>) {
  const started = performance.now();
  const authority = resolveLiveExecutionAuthority(environment);
  const midas = createServiceClient().schema('midas');
  const { data, error } = await midas.from('live_execution_intents').select(
    'durable_key,user_id,provider,broker_connection_id,intent,state,provider_order_id,receipt,updated_at')
    .in('state', ['submitted', 'unknown']).not('provider_order_id', 'is', null)
    .order('updated_at', { ascending: true }).limit(25);
  const { count, error: countError } = await midas.from('live_execution_intents')
    .select('durable_key', { count: 'exact', head: true })
    .in('state', ['prepared', 'submitted', 'unknown']).is('provider_order_id', null);
  if (error || countError || count === null) throw new Error('LIVE_RECONCILIATION_LEDGER_UNAVAILABLE');
  let unknown = 0;
  let processed = 0;
  for (const row of data ?? []) {
    // Finish an observation already started; leave untouched rows durable for
    // the next cycle instead of repeatedly launching overlapping long batches.
    if (processed > 0 && performance.now() - started >= OBSERVATION_BATCH_BUDGET_MS) break;
    processed++;
    const intent = row.intent as Record<string, unknown> | null;
    const { ownerId, credentialOwnerId, ...request } = intent ?? {};
    const parsed = liveIntentSchema.safeParse(request);
    const expectedKey = parsed.success ? [row.user_id, row.provider, parsed.data.idempotencyKey].map(encodeURIComponent).join(':') : null;
    if (!parsed.success || ownerId !== row.user_id || credentialOwnerId !== row.user_id ||
        parsed.data.provider !== row.provider || row.durable_key !== expectedKey ||
        !Number.isFinite(Date.parse(row.updated_at))) { unknown++; continue; }
    const ledger = new PostgresLiveExecutionLedger(midas, row.broker_connection_id);
    const expectedId = row.provider_order_id ?? row.receipt?.providerOrderId;
    // First acknowledgements belong to the submitting request. Observation
    // must never turn an in-flight reservation into an unknown submission.
    if (row.state === 'prepared' || typeof expectedId !== 'string' || !expectedId) { unknown++; continue; }
    let observer: OrderObserver | undefined;
    try {
      observer = await loadReadOnlyReconciliation(row.user_id, parsed.data.provider, row.broker_connection_id, environment);
      const record: LiveExecutionRecord = { intent: { ...parsed.data, ownerId: row.user_id, credentialOwnerId: row.user_id },
        state: row.state, providerOrderId: row.provider_order_id ?? undefined, receipt: row.receipt ?? undefined,
        updatedAt: Date.parse(row.updated_at) };
      const receipt = await observer.reconcile(record);
      // A receipt for another order must never alter this account's positions.
      if (receipt.providerOrderId !== expectedId) throw new Error('RECONCILIATION_ORDER_MISMATCH');
      const result = await persistObservation(ledger, row.durable_key, receipt, record.intent.quantity, record);
      if (result.state === 'unknown') unknown++;
    } catch {
      unknown++;
      await ledger.mark(row.durable_key, 'unknown').catch(() => undefined);
    } finally { await observer?.close?.().catch(() => undefined); }
  }
  return { enabled: authority.allowed, mode: 'observation_only',
    reason: authority.allowed ? null : authority.reason, busy: false,
    processed, deferred: (data?.length ?? 0) - processed, unknown, unresolvedWithoutProviderId: count };
}
