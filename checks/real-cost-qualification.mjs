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
