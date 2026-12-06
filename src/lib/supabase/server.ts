import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { createRequestClient } from './request-client';

export async function createClient() {
  const cookieStore = await cookies();

  return createRequestClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    cookieStore.getAll()
  );
}

export function createServiceClient() {
  return createSupabaseClient(
    process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      db: { schema: 'public' },
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
