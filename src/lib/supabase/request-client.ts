import { type CookieOptions } from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { readAccessToken } from './cookie-bearer';

type Cookie = { name: string; value: string };

export { isolatedCookieUser, readAccessToken } from './cookie-bearer';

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
