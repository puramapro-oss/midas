export const ISOLATED_DASHBOARD_TOKEN = 'isolated-dashboard-session-v1';
export const ISOLATED_DASHBOARD_EMAIL = 'isolated-dashboard@example.test';
export const ISOLATED_DASHBOARD_USER_ID = '11111111-1111-4111-8111-111111111111';

const LOOPBACK_HOSTS = new Set(['127.0.0.1:4611', '127.0.0.1:4612']);

export function isolatedDashboardUser() {
  return {
    id: ISOLATED_DASHBOARD_USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: ISOLATED_DASHBOARD_EMAIL,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    created_at: '2026-12-06T00:00:00.000Z',
  };
}

export function isolatedSupabaseOrigin(value: string | undefined): boolean {
  try {
    return new URL(value ?? '').origin === 'https://127.0.0.1:4612';
  } catch {
    return false;
  }
}

export function isolatedFixtureEnabled(env: Record<string, string | undefined> = process.env): boolean {
  // The Edge bundle inlines the public origin and may omit the non-public flag.
  // An explicit 0 still disables the fixture. Production origins never match.
  return isolatedSupabaseOrigin(env.NEXT_PUBLIC_SUPABASE_URL) && env.MIDAS_E2E_ISOLATED !== '0';
}

export function isolatedLoopbackHost(host: string | null | undefined): boolean {
  return typeof host === 'string' && LOOPBACK_HOSTS.has(host);
}

export function isolatedBearerMatches(authorization: string | null | undefined): boolean {
  if (!authorization?.startsWith('Bearer ')) return false;
  const token = authorization.slice('Bearer '.length);
  return token === ISOLATED_DASHBOARD_TOKEN && !token.includes('eyJ');
}

export function isolatedUserResponse(input: {
  enabled: boolean;
  host: string | null;
  authorization: string | null;
}) {
  if (!input.enabled || !isolatedLoopbackHost(input.host) || !isolatedBearerMatches(input.authorization)) return null;
  return isolatedDashboardUser();
}
