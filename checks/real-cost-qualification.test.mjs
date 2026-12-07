import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyPublishedSchedule, publishedBrokerSchedules, qualifyBrokerCosts, qualifyCapitalReadOnlyCosts } from './real-cost-qualification.mjs';

test('the October 2026 Vantage spread observation is not a fee series', () => {
  const result = qualifyBrokerCosts({ spreadBps: 1.2518554285799217, tradeEndpointCalls: 0 });
  assert.equal(result.status, 'REAL_COST_QUALIFICATION_UNAVAILABLE');
  assert.equal(result.financialAuthority, false);
  assert.equal(result.spreadObserved, true);
  assert.equal(result.profitability, null);
});

test('a present series still grants no profitability and no financial authority', () => {
  const result = qualifyBrokerCosts({
    feeSeries: [{ commission: 0.2, spreadBps: 1.2, sourceSha256: 'a'.repeat(64) }],
  });
  assert.equal(result.status, 'REAL_COST_SERIES_PRESENT');
  assert.equal(result.financialAuthority, false);
  assert.equal(result.profitability, null);
});

test('published broker pages do not become an account fee series', () => {
  for (const row of publishedBrokerSchedules) {
    const result = classifyPublishedSchedule(row);
    assert.equal(result.status, 'PUBLISHED_SCHEDULE_NOT_ACCOUNT_SERIES');
    assert.equal(result.financialAuthority, false);
    assert.equal(result.profitability, null);
    assert.equal(result.accountSeries, false);
  }
  const rejected = classifyPublishedSchedule({ ...publishedBrokerSchedules[0], profitability: 1 });
  assert.equal(rejected.status, 'PUBLISHED_SCHEDULE_REJECTED');
  assert.equal(rejected.profitability, null);
  const costs = qualifyBrokerCosts({
    spreadBps: 1.2518554285799217,
    tradeEndpointCalls: 0,
    published: publishedBrokerSchedules,
  });
  assert.equal(costs.status, 'REAL_COST_QUALIFICATION_UNAVAILABLE');
  assert.equal(costs.financialAuthority, false);
  assert.equal(costs.profitability, null);
});

test('the Capital.com read-only receipt matches the published BTC overnight table and no commission', () => {
  const result = qualifyCapitalReadOnlyCosts();
  assert.equal(result.status, 'CAPITAL_READ_ONLY_COSTS_QUALIFIED');
  assert.equal(result.financialAuthority, false);
  assert.equal(result.profitability, null);
  assert.equal(result.orders, 0);
  assert.equal(result.commission, 'PUBLISHED_NO_FEE');
  assert.equal(result.btcOvernight, 'MATCHES_PUBLISHED_TABLE');
  assert.equal(result.eurusdOvernight, 'ACCOUNT_OBSERVATION_NOT_THE_PUBLISHED_EUR_ADMIN_FEE');
  assert.equal(result.tradePermission, 'NOT_TESTED');
  assert.equal(result.currencyConversion, 'UNMEASURED');
  const ordered = qualifyCapitalReadOnlyCosts({ orderCalls: 1, tradePermission: 'NOT_TESTED', commissionField: 'absent' });
  assert.equal(ordered.status, 'CAPITAL_READ_ONLY_REJECTED');
  assert.equal(ordered.financialAuthority, false);
});
