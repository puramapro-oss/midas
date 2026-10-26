// Run only inside the deployed MIDAS container. GET requests only; no identifiers are emitted.
const env = process.env;
const output = { checkedAt: new Date().toISOString(), requests: [], tradeEndpointCalls: 0 };
const requireValue = (value, reason) => { if (!value) throw new Error(reason); };

async function getJson(url, token) {
  requireValue(!url.includes('/trade'), 'TRADE_ENDPOINT_FORBIDDEN');
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = performance.now();
    const response = await fetch(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { 'auth-token': token, Accept: 'application/json' },
    });
    output.requests.push({ http: response.status, elapsedMs: Math.round(performance.now() - started) });
    if (response.status !== 429) {
      const body = await response.json().catch(() => null);
      requireValue(response.ok && body !== null, 'READ_FAILED');
      return body;
    }
    const retryAfter = Number(response.headers.get('retry-after') || '0');
    requireValue(Number.isFinite(retryAfter) && retryAfter >= 0 && retryAfter <= 30, 'RATE_LIMIT_WAIT_UNBOUNDED');
    await new Promise(resolve => setTimeout(resolve, Math.max(1, retryAfter) * 1000));
  }
  throw new Error('RATE_LIMIT_PERSISTED');
}

try {
  requireValue(env.LIVE_TRADING_ENABLED === 'false' && env.NIYAMA_LIVE_EXECUTION === 'DENIED', 'GUARD_DRIFT');
  requireValue(env.METAAPI_TOKEN && env.METAAPI_ACCOUNT_ID && env.METAAPI_REGION, 'METAAPI_CONFIG_MISSING');
  const accounts = await getJson('https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai/users/current/accounts', env.METAAPI_TOKEN);
  requireValue(Array.isArray(accounts), 'ACCOUNT_LIST_INVALID');
  const candidates = accounts.filter(account => /vantage/i.test(String(account?.server || '')));
  const safeAccounts = [];
  for (const account of candidates.slice(0, 10)) {
    const id = account?._id;
    const region = account?.region || env.METAAPI_REGION;
    if (!id || !/^[A-Za-z0-9-]{3,128}$/.test(id) || !/^[a-z0-9-]{2,32}$/.test(region)) {
      safeAccounts.push({ configured: id === env.METAAPI_ACCOUNT_ID, status: 'INVALID_METADATA' });
      continue;
    }
    try {
      const info = await getJson(
        `https://mt-client-api-v1.${region}.agiliumtrade.ai/users/current/accounts/${id}/account-information`,
        env.METAAPI_TOKEN,
      );
      safeAccounts.push({
        configured: id === env.METAAPI_ACCOUNT_ID,
        server: String(info?.server || account.server || '').slice(0, 80),
        platform: info?.platform || account.platform,
        accountType: info?.type || 'UNKNOWN',
        tradeAllowed: info?.tradeAllowed === true,
        investorMode: info?.investorMode === true,
        state: account?.state || 'UNKNOWN',
        connectionStatus: account?.connectionStatus || 'UNKNOWN',
        status: 'READ_OK',
      });
    } catch (error) {
      safeAccounts.push({
        configured: id === env.METAAPI_ACCOUNT_ID,
        server: String(account.server || '').slice(0, 80),
        platform: account.platform,
        state: account?.state || 'UNKNOWN',
        connectionStatus: account?.connectionStatus || 'UNKNOWN',
        status: /^[A-Z_]{1,80}$/.test(error?.message || '') ? error.message : 'READ_ERROR',
      });
    }
  }
  const demos = safeAccounts.filter(account =>
    account.accountType === 'ACCOUNT_TRADE_MODE_DEMO' && account.tradeAllowed && !account.investorMode
  );
  output.status = 'PASS_READ_ONLY_INVENTORY';
  output.accountRecords = accounts.length;
  output.vantageMt4Records = candidates.length;
  output.configuredAccountFound = safeAccounts.some(account => account.configured);
  output.distinctAuthorizedDemoAvailable = demos.some(account => !account.configured);
  output.accounts = safeAccounts;
  output.guards = { liveTradingEnabled: false, niyamaLiveExecution: 'DENIED' };
  console.log(JSON.stringify(output));
} catch (error) {
  const reason = /^[A-Z_]{1,80}$/.test(error?.message || '') ? error.message : error?.constructor?.name;
  console.log(JSON.stringify({ ...output, status: 'BLOCKED', reason, privateDetailsWithheld: true }));
  process.exitCode = 1;
}
