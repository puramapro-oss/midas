// Executed inside the running MIDAS process environment. No orders or secrets in output.
const env = process.env;
const out = { checked_at: new Date().toISOString(), source: 'DEPLOYED_f630067',
  requests: [], trade_endpoint_calls: 0, approval_calls: 0, actual_stop_execution_tested: false };
const check = (value, reason) => { if (!value) throw new Error(reason); };
let phase = 'guards';
async function read(base, path, headers, body, label = path) {
  const started = performance.now();
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST', redirect: 'error',
    signal: AbortSignal.timeout(20_000), headers: { ...headers, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  out.requests.push({ endpoint: label, http: response.status, elapsed_ms: Math.round(performance.now() - started) });
  return { response, data };
}
try {
  check(env.LIVE_TRADING_ENABLED === 'false' && env.MIDAS_D2_DECISION === 'A' &&
    env.NIYAMA_LIVE_EXECUTION === 'DENIED' && env.NODE_TLS_REJECT_UNAUTHORIZED !== '0', 'GUARDS_INVALID');
  phase = 'broker_readiness';
  const cronHeaders = { authorization: `Bearer ${env.CRON_SECRET}` };
  const readiness = await read('http://127.0.0.1:3000', '/api/cron/broker-readiness', cronHeaders);
  out.readiness = { http: readiness.response.status, success: readiness.data?.success,
    mode: readiness.data?.mode, liveTradingEnabled: readiness.data?.liveTradingEnabled,
    providers: Object.fromEntries(['kraken', 'metaapi'].map(name => {
      const row = readiness.data?.providers?.[name] ?? {};
      return [name, Object.fromEntries(['status', 'evidence', 'latencyMs', 'checks', 'reason',
        'failedCheck', 'httpStatus', 'permissions', 'networkRestriction'].filter(k => k in row).map(k => [k, row[k]]))];
    })) };
  check(readiness.data?.mode === 'read_only' && readiness.data?.liveTradingEnabled === false, 'READINESS_GUARD_INVALID');
  phase = 'reconciliation';
  const reconcile = await read('http://127.0.0.1:3000', '/api/cron/live-reconciliation', cronHeaders);
  out.reconciliation = { http: reconcile.response.status,
    ...Object.fromEntries(['enabled', 'mode', 'reason', 'busy', 'unknown', 'checked', 'confirmed', 'failed', 'error']
      .filter(k => k in (reconcile.data ?? {})).map(k => [k, reconcile.data[k]])) };
  phase = 'rest_rpc';
  const dbHeaders = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Accept-Profile': 'midas', 'Content-Profile': 'midas' };
  const rest = await read(env.SUPABASE_URL,
    '/rest/v1/live_trading_authorizations?select=provider,status&user_id=eq.' + env.MIDAS_PERSONAL_OWNER_ID,
    dbHeaders, undefined, '/rest/v1/live_trading_authorizations[owner-filtered]');
  check(rest.response.status === 200 && Array.isArray(rest.data), 'REST_FAILED');
  out.consents = rest.data.map(row => ({ provider: row.provider, status: row.status }));
  check(out.consents.length === 2 && out.consents.every(row => row.status === 'pending'), 'CONSENT_STATE_CHANGED');
  const rpc = await read(env.SUPABASE_URL, '/rest/v1/rpc/live_execution_revision', dbHeaders,
    { p_user_id: env.MIDAS_PERSONAL_OWNER_ID, p_provider: 'metaapi' });
  check(rpc.response.status === 200 && /^(0|[1-9][0-9]*)$/.test(String(rpc.data)), 'READ_ONLY_RPC_FAILED');
  out.read_only_rpc = 'PASS';
  phase = 'api_isolation';
  out.unauthenticated = [];
  for (const path of ['/api/cron/broker-readiness', '/api/live/authorizations', '/api/agents/status']) {
    const response = await fetch('http://127.0.0.1:3000' + path,
      { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    out.unauthenticated.push({ path, http: response.status });
    check([401, 403].includes(response.status), 'AUTH_BOUNDARY_FAILED');
  }
  phase = 'metaapi';
  check(/^[a-z0-9-]{2,32}$/.test(env.METAAPI_REGION) &&
    /^[A-Za-z0-9-]{3,128}$/.test(env.METAAPI_ACCOUNT_ID), 'METAAPI_CONFIGURATION_INVALID');
  const base = `https://mt-client-api-v1.${env.METAAPI_REGION}.agiliumtrade.ai/users/current/accounts/${env.METAAPI_ACCOUNT_ID}`;
  const auth = { 'auth-token': env.METAAPI_TOKEN, Accept: 'application/json' };
  const accountRead = await read(base, '/account-information', auth);
  const account = accountRead.data;
  check(accountRead.response.status === 200 && account.platform === 'mt4' && account.currency === 'USD' &&
    account.tradeAllowed === true && account.investorMode === false && account.type === 'ACCOUNT_TRADE_MODE_REAL',
    'METAAPI_ACCOUNT_INVALID');
  const specRead = await read(base, '/symbols/ETHUSD/specification', auth);
  const quoteRead = await read(base, '/symbols/ETHUSD/current-price', auth);
  check(specRead.response.status === 200 && quoteRead.response.status === 200, 'METAAPI_MARKET_READ_FAILED');
  const spec = specRead.data, quote = quoteRead.data;
  check(spec.symbol === 'ETHUSD' && quote.symbol === 'ETHUSD' && spec.minVolume > 0 &&
    spec.contractSize > 0 && quote.bid > 0 && quote.ask >= quote.bid, 'METAAPI_MARKET_INVALID');
  const age = Date.now() - Date.parse(quote.time);
  const margins = {};
  for (const side of ['BUY', 'SELL']) {
    const price = side === 'BUY' ? quote.ask : quote.bid;
    const result = await read(base, '/calculate-margin', auth,
      { symbol: 'ETHUSD', type: `ORDER_TYPE_${side}`, volume: spec.minVolume, openPrice: price });
    check(result.response.status === 200 && Number.isFinite(result.data?.margin) && result.data.margin >= 0,
      'METAAPI_MARGIN_FAILED');
    margins[side] = { required_usd: result.data.margin, free_margin_sufficient: account.freeMargin > result.data.margin };
  }
  const spread = (quote.ask - quote.bid) / ((quote.ask + quote.bid) / 2) * 10000;
  const notional = spec.minVolume * spec.contractSize * quote.ask;
  out.metaapi = {
    auth: 'PASS', calculateMargin: 'PASS', account_type: 'REAL', tradeAllowed: true, investorMode: false,
    quote: { symbol: quote.symbol, bid: quote.bid, ask: quote.ask, time: quote.time, age_at_read_ms: age },
    specification: Object.fromEntries(['symbol', 'minVolume', 'volumeStep', 'contractSize', 'allowedOrderTypes',
      'tradeMode', 'priceCalculationMode', 'tickSize', 'point', 'stopsLevel', 'freezeLevel', 'digits']
      .filter(k => k in spec).map(k => [k, spec[k]])),
    min_notional_usd: notional, spread_bps: spread, margins,
    quote_pass_at_read: age >= 0 && age <= Number(env.MIDAS_VANTAGE_RISK_MAX_DATA_AGE_MS),
    spread_pass_at_read: spread <= Number(env.MIDAS_VANTAGE_RISK_MAX_SPREAD_BPS),
    notional_pass_at_read: notional <= Number(env.MIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL),
    sl_tp_declared: ['SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'].every(type => spec.allowedOrderTypes?.includes(type)),
    mutation_permission_runtime_verified: false,
  };
  out.status = 'PASS_READS_ONLY';
  process.stdout.write(JSON.stringify(out) + '\n');
} catch (error) {
  process.stdout.write(JSON.stringify({ ...out, status: 'BLOCKED', phase,
    reason: /^[A-Z_]{1,100}$/.test(error?.message ?? '') ? error.message : error?.constructor?.name,
    private_details_withheld: true }) + '\n');
  process.exitCode = 1;
}
