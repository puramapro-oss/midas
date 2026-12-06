import {
  ISOLATED_DASHBOARD_TOKEN,
  isolatedDashboardUser,
} from '../src/lib/supabase/isolated-session';

export function isolatedSessionCookie(token = ISOLATED_DASHBOARD_TOKEN) {
  const session = {
    access_token: token,
    refresh_token: 'isolated-refresh-not-a-credential',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user: token === ISOLATED_DASHBOARD_TOKEN
      ? isolatedDashboardUser()
      : { ...isolatedDashboardUser(), id: '22222222-2222-4222-8222-222222222222' },
  };
  return {
    name: 'sb-127-auth-token',
    value: `base64-${Buffer.from(JSON.stringify(session), 'utf8').toString('base64url')}`,
    url: 'https://127.0.0.1:4612/',
    secure: true,
    sameSite: 'Lax' as const,
    httpOnly: false,
  };
}
