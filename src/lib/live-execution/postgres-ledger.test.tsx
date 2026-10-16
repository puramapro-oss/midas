import { describe, expect, it } from 'vitest';
import { PostgresLiveExecutionLedger } from './postgres-ledger';
import type { LiveExecutionIntent } from './types';

const intent: LiveExecutionIntent = { idempotencyKey: '12345678', ownerId: 'owner', credentialOwnerId: 'owner',
  provider: 'kraken', symbol: 'BTC/USD', side: 'buy', type: 'market', quantity: 0.001,
  stopLoss: 90, takeProfit: 110, expectedPrice: 100 };

describe('Postgres live ledger', () => {
  it('maps prepare and mark RPCs without weakening owner scope', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const record = { intent, state: 'prepared', updatedAt: 1 };
    const client = { async rpc(name: string, args: Record<string, unknown>) {
      calls.push([name, args]);
      return { data: name === 'prepare_live_execution_intent' ? { inserted: true, record } : { ...record, state: 'submitted' }, error: null };
    } };
    const ledger = new PostgresLiveExecutionLedger(client, 'connection');
    await expect(ledger.prepare('owner:kraken:12345678', intent)).resolves.toMatchObject({ inserted: true });
    await expect(ledger.mark('owner:kraken:12345678', 'submitted')).resolves.toMatchObject({ state: 'submitted' });
    expect(calls[0][1]).toMatchObject({ p_user_id: 'owner', p_connection_id: 'connection' });
  });

  it('fails closed on malformed or failed RPC results', async () => {
    const failed = new PostgresLiveExecutionLedger({ async rpc() { return { data: null, error: { code: '08006' } }; } }, null);
    await expect(failed.prepare('owner:kraken:12345678', intent)).rejects.toThrow('08006');
  });
});
