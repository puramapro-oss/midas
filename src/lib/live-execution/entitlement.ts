/** Personal access is server-owned configuration, never a request preference. */
export function hasLiveEntitlement(input: {
  ownerId: string;
  credentialSource?: 'system' | 'user';
  subscriptionActive: boolean;
}, environment: Readonly<Record<string, string | undefined>>): boolean {
  if (input.credentialSource === 'system') {
    const configuredOwner = environment.MIDAS_PERSONAL_OWNER_ID?.trim();
    return Boolean(configuredOwner && configuredOwner === input.ownerId);
  }
  return input.subscriptionActive;
}
