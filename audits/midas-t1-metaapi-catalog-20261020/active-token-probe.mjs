// Run inside the MIDAS container. No secrets or private account amounts in output.
const env = process.env;
const safe = condition => { if (!condition) throw new Error('CHECK_FAILED'); };
try {
  safe(env.LIVE_TRADING_ENABLED === 'false' && env.MIDAS_D2_DECISION === 'A' &&
    env.NIYAMA_LIVE_EXECUTION === 'DENIED' && env.NODE_TLS_REJECT_UNAUTHORIZED !== '0');
  safe(/^[a-z0-9-]{2,32}$/.test(env.METAAPI_REGION) &&
    /^[A-Za-z0-9-]{3,128}$/.test(env.METAAPI_ACCOUNT_ID) && Boolean(env.METAAPI_TOKEN));
  const root = `https://mt-client-api-v1.${env.METAAPI_REGION}.agiliumtrade.ai/users/current/accounts/${env.METAAPI_ACCOUNT_ID}`;
  const requests = [];
  async function read(path, body) {
    const allowed = ['/account-information', '/symbols/ETHUSD/specification', '/symbols/ETHUSD/current-price', '/calculate-margin'];
    safe(allowed.includes(path) && (path === '/calculate-margin') === Boolean(body));
    const start = Date.now();
    const response = await fetch(root + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'auth-token': env.METAAPI_TOKEN, Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    requests.push({ endpoint: path, http: response.status, elapsed_ms: Date.now() - start });
    safe(response.status === 200);
    return response.json();
  }
  const account = await read('/account-information');
  safe(account.platform === 'mt4' && account.currency === 'USD' &&
    account.tradeAllowed === true && account.investorMode === false && account.type === 'ACCOUNT_TRADE_MODE_REAL');
  const spec = await read('/symbols/ETHUSD/specification');
  const quote = await read('/symbols/ETHUSD/current-price');
  safe(spec.symbol === 'ETHUSD' && quote.symbol === 'ETHUSD' &&
    spec.minVolume > 0 && spec.contractSize > 0 && quote.bid > 0 && quote.ask >= quote.bid);
  const quoteAge = Date.now() - Date.parse(quote.time);
  const margins = {};
  for (const side of ['BUY', 'SELL']) {
    const value = await read('/calculate-margin', { symbol: 'ETHUSD', type: `ORDER_TYPE_${side}`,
      volume: spec.minVolume, openPrice: quote.ask });
    safe(typeof value.margin === 'number' && Number.isFinite(value.margin) && value.margin >= 0);
    margins[side] = { required_usd: value.margin, free_margin_sufficient: account.freeMargin > value.margin };
  }
  console.log(JSON.stringify({ status: 'PASS_ACTIVE_CREDENTIAL_AUTH_AND_MARGIN', checked_at: new Date().toISOString(),
    credential_source: 'RUNNING_MIDAS_PROCESS_ENV', requests, margins, min_volume: spec.minVolume,
    min_notional_usd: spec.minVolume * spec.contractSize * quote.ask, quote_age_ms_at_read: quoteAge,
    spread_bps: (quote.ask - quote.bid) / ((quote.ask + quote.bid) / 2) * 10000,
    sl_tp_declared: ['SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'].every(type => spec.allowedOrderTypes.includes(type)),
    live_enabled: false, guards_preserved: true, trade_endpoint_calls: 0, actual_stop_execution_tested: false }));
} catch (error) {
  console.log(JSON.stringify({ status: 'BLOCKED', error_class: error?.constructor?.name ?? 'Unknown',
    details_withheld: true, trade_endpoint_calls: 0 }));
  process.exitCode = 1;
}
