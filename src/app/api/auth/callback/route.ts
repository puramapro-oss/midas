import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getSupabaseStorageKey } from '@/lib/supabase/storage-key'

const PUBLIC_URL_VARIABLES = [
  'AUTH_URL',
  'NEXTAUTH_URL',
  'SITE_URL',
  'NEXT_PUBLIC_SITE_URL',
  'NEXT_PUBLIC_APP_URL',
] as const

function usablePublicOrigin(value: string): string | null {
  try {
    const url = new URL(value)
    const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
    if (url.username || url.password || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

function resolvePublicOrigin(requestUrl: string): string | null {
  for (const name of PUBLIC_URL_VARIABLES) {
    const configured = process.env[name]?.trim()
    if (configured) return usablePublicOrigin(configured)
  }
  return usablePublicOrigin(requestUrl)
}

export async function GET(request: NextRequest) {
  const publicOrigin = resolvePublicOrigin(request.url)
  if (!publicOrigin) {
    return NextResponse.json({ error: 'auth_callback_unavailable' }, { status: 503 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const next = searchParams.get('next') ?? '/dashboard'

    if (!code) {
      return NextResponse.redirect(`${publicOrigin}/login?error=missing_code`)
    }

    // Only local absolute paths may receive the freshly established session.
    // In particular, origin + "@host" is a URL whose host is the attacker.
    const localPath = next.startsWith('/') && !next.startsWith('//') &&
      !/[\\\u0000-\u0020\u007f]/.test(next)
    const candidate = new URL(localPath ? next : '/dashboard', publicOrigin)
    const redirectTo = candidate.origin === publicOrigin ? candidate.href : `${publicOrigin}/dashboard`
    const response = NextResponse.redirect(redirectTo)

    const publicSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const supabase = createServerClient(
      process.env.SUPABASE_URL?.trim() || publicSupabaseUrl,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        // The verifier originates in the browser and is named from the public
        // Supabase host. Keep that namespace while exchanging over Docker.
        cookieOptions: { name: getSupabaseStorageKey(publicSupabaseUrl) },
        cookies: {
          getAll() {
            return request.cookies.getAll()
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, options)
            })
          },
        },
      }
    )

    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (error) {
      return NextResponse.redirect(`${publicOrigin}/login?error=auth_failed`)
    }

    return response
  } catch {
    return NextResponse.redirect(`${publicOrigin}/login?error=callback_error`)
  }
}
