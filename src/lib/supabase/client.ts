import { createBrowserClient } from '@supabase/ssr';
import { getSupabaseStorageKey } from './storage-key';

let clientInstance: ReturnType<typeof createBrowserClient> | undefined;

export function createClient() {
  if (clientInstance) return clientInstance;

  const publicSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  clientInstance = createBrowserClient(
    publicSupabaseUrl,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // The callback uses the private Docker URL to exchange the code, but it
      // must consume the verifier written under this browser-facing namespace.
      cookieOptions: { name: getSupabaseStorageKey(publicSupabaseUrl) },
      db: { schema: 'public' },
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    }
  );

  return clientInstance;
}
