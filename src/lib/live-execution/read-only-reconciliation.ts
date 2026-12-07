import { decrypt } from '@/lib/exchange/encryption';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { createServiceClient } from '@/lib/supabase/server';
import { KrakenExecutionAdapter, MetaApiExecutionAdapter } from './adapters';
import { createMetaApiTradeTransport } from './provider-transports';
import { isLiveProvider, type LiveExecutionAdapter, type LiveProvider } from './types';

export type OrderObserver = Pick<LiveExecutionAdapter, 'reconcile'> & { close?: () => Promise<void> };
const refuseMutation = async (): Promise<never> => { throw new Error('READ_ONLY_RECONCILIATION'); };
function required(value: string | undefined): string {
  if (!value?.trim()) throw new Error('RECONCILIATION_CREDENTIAL_MISSING');
  return value.trim();
}

/** Observe only the original journal account, even after its trading consent is revoked.
 * No order permission, subscription or risk override is granted by this boundary.
 */
export async function loadReadOnlyReconciliation(ownerId: string, provider: LiveProvider,
  connectionId: string | null, environment: Readonly<Record<string, string | undefined>>): Promise<OrderObserver> {
  if (!isLiveProvider(provider)) throw new Error('UNSUPPORTED_LIVE_PROVIDER');
  if (provider === 'metaapi') throw new Error('METAAPI_OPERATIONAL_PATH_RETIRED');
  let identifier: string, secret: string, region: string | undefined;
  if (connectionId === null) {
    if (!ownerId || ownerId !== environment.MIDAS_PERSONAL_OWNER_ID) throw new Error('SYSTEM_OWNER_MISMATCH');
    identifier = required(provider === 'kraken' ? environment.KRAKEN_API_KEY : environment.METAAPI_ACCOUNT_ID);
    secret = required(provider === 'kraken' ? environment.KRAKEN_API_SECRET : environment.METAAPI_TOKEN);
    region = environment.METAAPI_REGION;
  } else {
    const { data, error } = await createServiceClient().schema('midas').from('broker_connections')
      .select('id,user_id,provider,environment,region,identifier_encrypted,identifier_iv,secret_encrypted,secret_iv')
      .eq('id', connectionId).eq('user_id', ownerId).eq('provider', provider).maybeSingle();
    if (error || !data || data.id !== connectionId || data.user_id !== ownerId || data.provider !== provider ||
        data.environment !== 'mainnet_readonly') throw new Error('RECONCILIATION_ACCOUNT_UNAVAILABLE');
    identifier = decrypt(data.identifier_encrypted, data.identifier_iv);
    secret = decrypt(data.secret_encrypted, data.secret_iv);
    region = data.region;
  }
  if (provider === 'kraken') {
    const exchange = createExchangeClient('kraken', { apiKey: identifier, secret, testnet: false });
    const adapter = new KrakenExecutionAdapter({ createOrder: refuseMutation, cancelOrder: refuseMutation,
      fetchOrder: (id, symbol) => exchange.fetchOrder(id, symbol) });
    return { reconcile: record => adapter.reconcile(record), close: async () => { await exchange.close?.(); } };
  }
  const transport = createMetaApiTradeTransport({ token: secret, accountId: identifier, region: required(region) });
  const adapter = new MetaApiExecutionAdapter({ trade: refuseMutation, readOrder: id => transport.readOrder(id) });
  return { reconcile: record => adapter.reconcile(record) };
}
