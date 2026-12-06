import { stringFromBase64URL, type CookieOptions } from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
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

/**
 * Request-scoped verifier. Only the browser's Supabase auth lock owns refresh.
 * Background API/RSC responses must not roll a newer browser cookie backwards.
 * GoTrue still verifies getUser; PostgreSQL still enforces the bearer/RLS.
 * Missing, revoked or expired tokens fail closed, without refreshing or clearing
 * a possibly newer browser session. PKCE establishment has its own callback.
 */
export function createRequestClient<Schema extends string = 'public'>(url: string, anonKey: string, cookies: Cookie[], fetcher?: typeof fetch, schema: Schema = 'public' as Schema) {
  // The browser-facing URL also defines the Supabase cookie name. In isolated
  // Docker staging, server requests must instead use the private network URL;
  // keep those two concerns separate so the signed browser bearer is still
  // selected from the correct cookie and then verified by the same Supabase.
  const serverUrl = process.env.SUPABASE_URL?.trim() || url;
  const accessToken = readAccessToken(url, cookies);
  // Match the existing ungenerated database type; preserve each caller's schema.
  const client = createSupabaseClient(serverUrl, anonKey, {
    db: { schema },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      ...(fetcher ? { fetch: fetcher } : {}),
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    },
  });
  const verifyUser = client.auth.getUser.bind(client.auth);
  // No session is installed in this client. In particular, no refresh token is
  // ever passed to the SDK or held by a server-side auth storage/refresh lock.
  client.auth.getUser = jwt => verifyUser(jwt ?? accessToken ?? undefined);
  return client;
}

/** Compatibility boundary for existing request factories; cookie writes are impossible. */
export function createReadOnlyServerClient<Schema extends string = 'public'>(url: string, anonKey: string, options: {
  cookies: { getAll: () => Cookie[]; setAll?: (values: Array<Cookie & { options: CookieOptions }>) => void };
  db?: { schema: Schema };
}) {
  return createRequestClient(url, anonKey, options.cookies.getAll(), undefined, options.db?.schema);
}
