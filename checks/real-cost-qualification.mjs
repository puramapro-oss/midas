/** Pages read on 2026-12-06. They are not an account export and not a profit. */
export const publishedBrokerSchedules = Object.freeze([
  Object.freeze({
    broker: 'capital.com',
    source: 'https://capital.com/en-int/ways-to-trade/fees-and-charges',
    readOn: '2026-12-06',
    accountSeries: false,
    note: 'Commission publiee NO FEE. Spreads dynamiques. Table overnight indicative, pas une serie de compte.',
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
