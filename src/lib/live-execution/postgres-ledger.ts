import type { LiveExecutionIntent, LiveExecutionLedger, LiveExecutionRecord, ProviderReceipt } from './types';

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<RpcResult> };

function recordFrom(value: unknown): LiveExecutionRecord {
  if (!value || typeof value !== 'object') throw new Error('INVALID_LEDGER_RECORD');
  const row = value as Record<string, unknown>;
  if (!row.intent || typeof row.intent !== 'object' || typeof row.state !== 'string' ||
      !['prepared', 'submitted', 'unknown', 'confirmed', 'rejected', 'canceled'].includes(row.state) ||
      typeof row.updatedAt !== 'number' || !Number.isFinite(row.updatedAt)) throw new Error('INVALID_LEDGER_RECORD');
  return {
    intent: row.intent as LiveExecutionIntent,
    state: row.state as LiveExecutionRecord['state'],
    providerOrderId: typeof row.providerOrderId === 'string' ? row.providerOrderId : undefined,
    receipt: row.receipt && typeof row.receipt === 'object' ? row.receipt as ProviderReceipt : undefined,
    updatedAt: row.updatedAt,
  };
}

export class PostgresLiveExecutionLedger implements LiveExecutionLedger {
  constructor(private readonly client: RpcClient, private readonly connectionId: string | null,
    private readonly riskRevision: string | null = null) {}

  async prepare(key: string, intent: LiveExecutionIntent) {
    if (intent.accountScope) throw new Error('ACCOUNT_SCOPED_LEDGER_REQUIRED');
    if (this.riskRevision === null || !/^\d+$/.test(this.riskRevision)) throw new Error('RISK_SNAPSHOT_REQUIRED');
    const { data, error } = await this.client.rpc('prepare_live_execution_intent_guarded', {
      p_durable_key: key,
      p_user_id: intent.ownerId,
      p_provider: intent.provider,
      p_connection_id: this.connectionId,
      p_idempotency_key: intent.idempotencyKey,
      p_intent: intent,
      p_expected_revision: this.riskRevision,
    });
    if (error || !data || typeof data !== 'object') throw new Error(error?.code ?? 'LEDGER_PREPARE_FAILED');
    const result = data as { inserted?: unknown; record?: unknown };
    if (typeof result.inserted !== 'boolean') throw new Error('INVALID_LEDGER_PREPARE_RESULT');
    return { inserted: result.inserted, record: recordFrom(result.record) };
  }

  async mark(key: string, state: LiveExecutionRecord['state'], receipt?: ProviderReceipt) {
    const { data, error } = await this.client.rpc('mark_live_execution_intent', {
      p_durable_key: key,
      p_state: state,
      p_receipt: receipt ?? null,
      p_error_code: null,
    });
    if (error) throw new Error(error.code ?? 'LEDGER_MARK_FAILED');
    return recordFrom(data);
  }
}
