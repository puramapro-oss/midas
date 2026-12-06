import { NextResponse } from 'next/server';

// D2=A also applies to direct handler calls. Paper transactions use /api/paper/.
// The atomic paper engine accounts for PAPER_FEE_RATE at entry and exit.
export async function POST() {
  return NextResponse.json({ error: 'MIDAS autorise uniquement les simulations éducatives via le parcours paper.',
    code: 'EDUCATION_ONLY' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
}
