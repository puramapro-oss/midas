import 'server-only';

import type { ProviderProbe } from '../brokers/server-readiness.ts';
import { classifyCapitalRoute } from './capital-read-allowlist.ts';

const LIVE_API = 'https://api-capital.backend-capital.com/api/v1';
const permissions = { trading: 'unknown', funding: 'unknown', withdrawals: 'unknown' } as const;

function matchesAccount(accounts: unknown, accountId: string, requireEnabled: boolean) {
  if (!Array.isArray(accounts)) return false;
  const matches = accounts.filter(account => account?.accountId === accountId);
  return matches.length === 1 && (!requireEnabled || matches[0].status === 'ENABLED');
}

/** The owner check belongs to the personal route. No credentials or session leave this probe. */
export async function probeCapitalPersonalRead(
  environment: Readonly<Record<string, string | undefined>>,
  request: typeof fetch = fetch,
): Promise<ProviderProbe> {
  const started = Date.now();
  const { MIDAS_CAPITAL_API_KEY: apiKey, MIDAS_CAPITAL_IDENTIFIER: identifier,
    MIDAS_CAPITAL_API_PASSWORD: password, MIDAS_CAPITAL_ACCOUNT_ID: accountId } = environment;
  const unavailable = (reason: ProviderProbe['reason']): ProviderProbe => ({
    status: reason === 'configuration_missing' ? 'not_configured' : 'down',
    reason, checks: [], evidence: 'none', latencyMs: Date.now() - started, permissions,
  });
  if (!apiKey?.trim() || !identifier?.trim() || !password?.trim() || !accountId?.trim()) {
    return unavailable('configuration_missing');
  }
  if (accountId !== accountId.trim() || apiKey !== apiKey.trim() || identifier !== identifier.trim()) {
    return unavailable('invalid_configuration');
  }

  try {
    const options = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8_000) } as const;
    // POST is reserved for authentication. Never switch accounts or follow a provider-supplied URL.
    classifyCapitalRoute('POST', '/session');
    const login = await request(`${LIVE_API}/session`, {
      ...options, method: 'POST', headers: { 'X-CAP-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    if (login.status !== 200 || login.redirected) {
      return unavailable(login.status === 429 ? 'provider_rate_limited' : 'provider_rejected');
    }
    const cst = login.headers.get('CST');
    const token = login.headers.get('X-SECURITY-TOKEN');
    if (!cst || !token || /[\s,]/.test(cst + token)) return unavailable('provider_rejected');
    const session = await login.json();
    if (session?.currentAccountId !== accountId || !matchesAccount(session.accounts, accountId, false)) {
      return unavailable('provider_rejected');
    }

    classifyCapitalRoute('GET', '/accounts');
    const result = await request(`${LIVE_API}/accounts`, {
      ...options, method: 'GET', headers: { CST: cst, 'X-SECURITY-TOKEN': token },
    });
    if (result.status !== 200 || result.redirected) {
      return unavailable(result.status === 429 ? 'provider_rate_limited' : 'provider_rejected');
    }
    if (!matchesAccount((await result.json())?.accounts, accountId, true)) return unavailable('provider_rejected');
    return { status: 'up', checks: ['session', 'account'], evidence: 'authenticated_read_only_get',
      latencyMs: Date.now() - started, permissions };
  } catch {
    return unavailable('provider_connection_failed');
  }
}
