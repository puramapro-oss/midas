import { NextResponse, type NextRequest } from 'next/server';
import { isolatedFixtureEnabled, isolatedUserResponse } from '@/lib/supabase/isolated-session';

function denied() {
  return NextResponse.json({ message: 'unauthorized' }, {
    status: 401,
    headers: { 'cache-control': 'no-store' },
  });
}

export function GET(request: NextRequest) {
  const user = isolatedUserResponse({
    enabled: isolatedFixtureEnabled(),
    host: request.headers.get('host'),
    authorization: request.headers.get('authorization'),
  });
  if (!user) return denied();
  return NextResponse.json(user, { headers: { 'cache-control': 'no-store' } });
}

export function POST() {
  return denied();
}
