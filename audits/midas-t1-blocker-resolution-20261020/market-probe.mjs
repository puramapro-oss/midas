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
