import { NextRequest, NextResponse } from 'next/server';
import { isLocale } from '@/i18n/locales';

export async function POST(request: NextRequest) {
  try {
    const { locale } = await request.json();
    if (!isLocale(locale)) {
      return NextResponse.json({ error: 'Invalid locale' }, { status: 400 });
    }

    const response = NextResponse.json({ success: true, locale });
    response.cookies.set('midas-locale', locale, {
      path: '/',
      maxAge: 365 * 24 * 60 * 60,
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    });
    return response;
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}
