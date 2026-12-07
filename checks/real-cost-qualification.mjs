/** Pages read on 2026-12-06. They are not an account export and not a profit. */
export const publishedBrokerSchedules = Object.freeze([
  Object.freeze({
    broker: 'capital.com',
    source: 'https://capital.com/en-int/ways-to-trade/fees-and-charges',
    readOn: '2026-12-07',
    accountSeries: false,
    note: 'Commission publiee NO FEE. Spreads dynamiques. La table overnight du 7 decembre 2026 n est pas une serie de fills.',
  }),
  Object.freeze({
    broker: 'vantage',
    source: 'https://www.vantagemarkets.com/en-au/cfd-trading/fees/commission/',
    readOn: '2026-12-06',
    accountSeries: false,
    note: 'RAW Classic, RAW ECN, Pro ECN et RAW Premium publient des commissions differentes selon le compte et la region. Aucune n est la serie du compte MIDAS.',
  }),
  Object.freeze({
    broker: 'metaapi',
    source: 'https://metaapi.cloud/docs/client/restApi/api/retrieveMarketData/readSymbolSpecification/',
    readOn: '2026-12-06',
    accountSeries: false,
    note: 'La specification de symbole et la metrique commissions exigent un compte autorise. Aucun appel de compte n a ete fait.',
  }),
]);

export function classifyPublishedSchedule(schedule) {
  const named = Boolean(schedule && typeof schedule.source === 'string' && schedule.source.startsWith('https://'));
  if (!named || schedule.accountSeries !== false || schedule.profitability !== undefined) {
    return Object.freeze({
      status: 'PUBLISHED_SCHEDULE_REJECTED',
      financialAuthority: false,
      profitability: null,
      accountSeries: false,
    });
  }
  return Object.freeze({
    status: 'PUBLISHED_SCHEDULE_NOT_ACCOUNT_SERIES',
    financialAuthority: false,
    profitability: null,
    accountSeries: false,
  });
}

/** Historical broker costs. A spread observation is not a fee series and not a profit. */
export function qualifyBrokerCosts(observation) {
  const spreadObserved = Number.isFinite(observation?.spreadBps);
  const slippageObserved = Number.isFinite(observation?.slippageBps);
  const series = observation?.feeSeries;
  const usable = Array.isArray(series) && series.length > 0 && series.every(row =>
    Number.isFinite(row?.commission) && Number.isFinite(row?.spreadBps) && /^[a-f0-9]{64}$/.test(row?.sourceSha256 ?? ''));
  if (!usable) {
    return Object.freeze({
      status: 'REAL_COST_QUALIFICATION_UNAVAILABLE',
      financialAuthority: false,
      spreadObserved,
      slippageObserved,
      profitability: null,
    });
  }
  return Object.freeze({
    status: 'REAL_COST_SERIES_PRESENT',
    financialAuthority: false,
    spreadObserved: true,
    slippageObserved,
    profitability: null,
  });
}

/** Account receipt of 2026-12-07. No order was sent. Spreads stay point-in-time. */
export const capitalReadOnlyObservation = Object.freeze({
  receiptSha256: '13754fb0c19883ab1798241ce36dc8598b46ee65fa0203a5c66a0fe11017e70d',
  orderCalls: 0,
  tradePermission: 'NOT_TESTED',
  commissionField: 'absent',
  eurusdOvernightLong: -0.00411,
  eurusdOvernightShort: -0.00411,
  btcusdOvernightLong: -0.0616438,
  btcusdOvernightShort: 0.0136986,
});

/** Public charges page read on 2026-12-07. Not an account export. */
export const capitalPublishedTariff = Object.freeze({
  source: 'https://capital.com/en-int/ways-to-trade/fees-and-charges',
  readOn: '2026-12-07',
  tradingCommission: 'NO_FEE',
  currencyConversionRetail: 0.007,
  currencyConversionPro: 0.005,
  btcusdOvernightLong: -0.06164,
  btcusdOvernightShort: 0.01370,
  eurDailyAdminFee: 0.01111,
  gbpDailyAdminFee: 0.01096,
});

function closeEnough(left, right) {
  return Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) <= 0.00001;
}

export function qualifyCapitalReadOnlyCosts(observation = capitalReadOnlyObservation, tariff = capitalPublishedTariff) {
  const closed = observation?.orderCalls === 0 && observation?.tradePermission === 'NOT_TESTED' && observation?.commissionField === 'absent';
  const published = tariff?.tradingCommission === 'NO_FEE' && tariff?.source === capitalPublishedTariff.source;
  const btcMatches = closeEnough(observation?.btcusdOvernightLong, tariff?.btcusdOvernightLong)
    && closeEnough(observation?.btcusdOvernightShort, tariff?.btcusdOvernightShort);
  const eurusdMatchesAdmin = closeEnough(Math.abs(observation?.eurusdOvernightLong), tariff?.eurDailyAdminFee)
    && closeEnough(Math.abs(observation?.eurusdOvernightShort), tariff?.eurDailyAdminFee);
  if (!closed || !published || !btcMatches || eurusdMatchesAdmin || typeof observation?.receiptSha256 !== 'string') {
    return Object.freeze({
      status: 'CAPITAL_READ_ONLY_REJECTED',
      financialAuthority: false,
      profitability: null,
      orders: 0,
    });
  }
  return Object.freeze({
    status: 'CAPITAL_READ_ONLY_COSTS_QUALIFIED',
    financialAuthority: false,
    profitability: null,
    orders: 0,
    commission: 'PUBLISHED_NO_FEE',
    btcOvernight: 'MATCHES_PUBLISHED_TABLE',
    eurusdOvernight: 'ACCOUNT_OBSERVATION_NOT_THE_PUBLISHED_EUR_ADMIN_FEE',
    spread: 'POINT_IN_TIME',
    currencyConversion: 'UNMEASURED',
    tradePermission: 'NOT_TESTED',
    receiptSha256: observation.receiptSha256,
  });
}
