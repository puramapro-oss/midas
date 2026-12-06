import { stringFromBase64URL } from '@supabase/ssr';
import { isolatedBearerMatches, isolatedDashboardUser, isolatedFixtureEnabled, isolatedLoopbackHost } from './isolated-session';
import { getSupabaseStorageKey } from './storage-key';

type Cookie = { name: string; value: string };

/** Cookie content is untrusted: extract only the bearer, never its user/claims. */
export function readAccessToken(url: string, cookies: Cookie[]): string | null {
  const key = getSupabaseStorageKey(url);
  const values = new Map(cookies.map(cookie => [cookie.name, cookie.value]));
  let packed = values.get(key) ?? '';
  if (!packed) {
    // Same contiguous chunk format as @supabase/ssr; bounded by input size.
    for (let index = 0; index < cookies.length; index++) {
      const chunk = values.get(`${key}.${index}`);
      if (!chunk) break;
      packed += chunk;
    }
  }
  if (!packed) return null;
  try {
    const session: unknown = JSON.parse(packed.startsWith('base64-') ? stringFromBase64URL(packed.slice(7)) : packed);
    if (!session || typeof session !== 'object' || !('access_token' in session)) return null;
    const token = session.access_token;
    return typeof token === 'string' && token.length > 0 && !/[\r\n]/.test(token) ? token : null;
  } catch { return null; }
}

/** Loopback fixture only. The cookie bearer is checked; its embedded user is ignored. */
export function isolatedCookieUser(host: string | null, cookies: Cookie[], env: Record<string, string | undefined> = process.env) {
  if (!isolatedFixtureEnabled(env) || !isolatedLoopbackHost(host)) return null;
  const publicUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!publicUrl) return null;
  const token = readAccessToken(publicUrl, cookies);
  if (!isolatedBearerMatches(token ? `Bearer ${token}` : null)) return null;
  return isolatedDashboardUser();
}
