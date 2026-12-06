import { readPaperTrades, recordedError, RECORDED_CACHE } from '@/lib/trading/recorded-performance';
import { recordedPeriod, selectRecordedPeriod, buildRecordedReport } from '@/lib/trading/recorded-report';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';

async function getAuthUser() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() {},
      },
    }
  );
  const { data: { user }, error } = await supabase.auth.getUser();
  return { user: error ? null : user, supabase };
}

export async function GET(request: Request) {
  try {
    const { user, supabase } = await getAuthUser();
    if (!user) return NextResponse.json({ code: 'UNAUTHENTICATED', error: 'Non authentifié' }, { status: 401, headers: RECORDED_CACHE });
    const asOf = Date.now();
    const period = recordedPeriod(new URL(request.url).searchParams, asOf);
    const trades = selectRecordedPeriod(await readPaperTrades(supabase, user.id, asOf), period);
    return NextResponse.json({ ...buildRecordedReport(trades, asOf), period }, { headers: RECORDED_CACHE });
  } catch (error) {
    const failure = recordedError(error);
    return NextResponse.json(failure.body, { status: failure.status, headers: RECORDED_CACHE });
  }
}
