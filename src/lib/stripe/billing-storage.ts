type StorageProbe = { rpc(name: string): PromiseLike<{ data: unknown; error: unknown }> };

/** Necessary storage check, not certification of central financial fulfillment. */
export async function assertBillingStorageAvailable(client: StorageProbe): Promise<void> {
  const { data, error } = await client.rpc('billing_storage_available');
  if (error || data !== true) throw new Error('BILLING_STORAGE_UNAVAILABLE');
}
