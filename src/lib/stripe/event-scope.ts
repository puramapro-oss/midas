/** Stripe signatures authenticate the account, not the application within it. */
export function isMidasStripeObject(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const object = value as Record<string, unknown>;
  const parent = object.parent as Record<string, unknown> | undefined;
  const parentDetails = parent?.subscription_details as Record<string, unknown> | undefined;
  const legacyDetails = object.subscription_details as Record<string, unknown> | undefined;
  const labels: unknown[] = [];
  for (const metadata of [object.metadata, parentDetails?.metadata, legacyDetails?.metadata]) {
    if (!metadata || typeof metadata !== 'object') continue;
    const values = metadata as Record<string, unknown>;
    for (const key of ['app', 'app_slug', 'app_id']) {
      if (values[key] !== undefined) labels.push(values[key]);
    }
  }
  return labels.length > 0 && labels.every(label => label === 'midas');
}
