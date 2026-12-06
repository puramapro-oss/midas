// Execute inside the deployed MIDAS container. This file never calls a trade endpoint.
const env = process.env;
const check = (value, reason) => { if (!value) throw new Error(reason); };
const output = { checkedAt: new Date().toISOString(), source: 'DEPLOYED_3f22843', requests: [], tradeEndpointCalls: 0 };

async function read(base, path, headers = {}) {
  check(!path.includes('/trade'), 'TRADE_ENDPOINT_FORBIDDEN');
  const started = performance.now();
  const response = await fetch(base + path, {
    method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000), headers,
  });
  output.requests.push({ endpoint: path, http: response.status, elapsedMs: Math.round(performance.now() - started) });
  const data = await response.json().catch(() => null);
  check(response.status === 200, 'READ_FAILED');
  return data;
}

try {
  check(env.LIVE_TRADING_ENABLED === 'false' && env.NIYAMA_LIVE_EXECUTION === 'DENIED' &&
    env.MIDAS_D2_DECISION === 'A', 'GUARD_DRIFT');
  check(/^[a-z0-9-]{2,32}$/.test(env.METAAPI_REGION) &&
    /^[A-Za-z0-9-]{3,128}$/.test(env.METAAPI_ACCOUNT_ID) && Boolean(env.METAAPI_TOKEN),
  'METAAPI_CONFIG_INVALID');
  const root = `https://mt-client-api-v1.${env.METAAPI_REGION}.agiliumtrade.ai/users/current/accounts/${env.METAAPI_ACCOUNT_ID}`;
  const headers = { 'auth-token': env.METAAPI_TOKEN, Accept: 'application/json' };
  const account = await read(root, '/account-information', headers);
  check(account.server === 'VantageMarkets-Live 6' && account.platform === 'mt4' &&
    account.type === 'ACCOUNT_TRADE_MODE_REAL', 'VANTAGE_IDENTITY_MISMATCH');
  check(account.tradeAllowed === true && account.investorMode === false, 'VANTAGE_RIGHTS_DENIED');
  const spec = await read(root, '/symbols/EURUSD/specification', headers);
  const quote = await read(root, '/symbols/EURUSD/current-price', headers);
  check(spec.symbol === 'EURUSD' && quote.symbol === 'EURUSD' && quote.bid > 0 && quote.ask >= quote.bid,
    'EURUSD_DATA_INVALID');
  const quoteAgeMs = Date.now() - Date.parse(quote.time);
  check(Number.isFinite(quoteAgeMs) && quoteAgeMs >= 0, 'QUOTE_TIME_INVALID');
  const orderTypes = Array.isArray(spec.allowedOrderTypes) ? spec.allowedOrderTypes : [];
  output.status = 'PASS_VANTAGE_RIGHTS_READ_ONLY';
  output.identity = { server: account.server, platform: account.platform, accountType: account.type };
  output.permissions = { tradeAllowed: account.tradeAllowed, investorMode: account.investorMode };
  output.market = {
    symbol: 'EURUSD', quoteAgeMs, freshUnderConfiguredLimit:
      quoteAgeMs <= Number(env.MIDAS_VANTAGE_RISK_MAX_DATA_AGE_MS),
    spreadBps: (quote.ask - quote.bid) / ((quote.ask + quote.bid) / 2) * 10_000,
    tradeMode: spec.tradeMode,
    slTpDeclared: ['SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'].every(value => orderTypes.includes(value)),
    stopsLevelFinite: Number.isFinite(spec.stopsLevel), freezeLevelFinite: Number.isFinite(spec.freezeLevel),
  };
  output.guards = { liveTradingEnabled: false, niyamaLiveExecution: 'DENIED', killSwitchRequired: true };
  output.actualOrderLifecycleTested = false;
  console.log(JSON.stringify(output));
} catch (error) {
  const reason = /^[A-Z_]{1,100}$/.test(error?.message ?? '') ? error.message : error?.constructor?.name;
  console.log(JSON.stringify({ ...output, status: 'BLOCKED', reason, privateDetailsWithheld: true }));
  process.exitCode = 1;
}
