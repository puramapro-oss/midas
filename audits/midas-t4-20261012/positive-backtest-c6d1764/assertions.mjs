// Independent expected.json is produced by prepare.py, never by the engine.
import assert from 'node:assert/strict';

export function close(actual, expected, label, tolerance = 1e-8) {
  assert.equal(typeof actual, 'number', label);
  assert(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `${label}: actual=${actual}, expected=${expected}, absolute tolerance=${tolerance}`);
}

export function assertPositiveReply(body, fixture, expected) {
  assert.equal(body.currency, 'USDT'); assert.equal(body.pnl_basis, 'net');
  assert.equal(body.market_data_source, 'binance'); // parser label, NOT live provenance
  assert.deepEqual(body.coverage, { complete: true, first_open_time: fixture.candles[0].timestamp,
    end_exclusive: Date.parse(fixture.request.endDate), candles: 180, warmup_candles: 50 });
  assert.deepEqual(body.assumptions, { execution: 'next_bar_open', intrabar: 'stop_before_target', fees: 'simulated',
    slippage: 'fixed_percentage', finalPosition: 'forced_closed', valuation: 'bar_close', monthlyReturns: 'realized_cash_without_empty_months' });
  const { result } = body;
  assert.equal(result.config.fee_rate, .001); assert.equal(result.config.slippage_pct, .05);
  assert.equal(result.config.initial_capital, 10000); assert.equal(result.config.leverage, 1);
  assert.equal(result.config.max_concurrent_positions, 1);
  assert.equal(result.trades.length, 1);
  for (const [key, value] of Object.entries(expected.trade)) {
    if (typeof value === 'number') close(result.trades[0][key], value, `trade.${key}`);
    else assert.equal(result.trades[0][key], value, key);
  }
  for (const [key, value] of Object.entries(expected.summary)) {
    if (typeof value === 'number') close(result.summary[key], value, `summary.${key}`, 1e-7);
    else assert.deepEqual(result.summary[key], value, key);
  }
  assert.deepEqual(result.summary.metric_basis, { returns: 'portfolio_equity_per_bar', period_ms: 14400000,
    periods_per_year: 2190, sample_count: 180, risk_free_rate_annual: 0,
    minimum_acceptable_return_annual: 0, annualization: 'sqrt_time_assumes_uncorrelated_returns' });
  assert.equal(result.equity_curve.length, 181); assert.equal(result.drawdown_curve.length, 181);
  for (const [index, point] of expected.equity_curve.entries()) {
    assert.equal(result.equity_curve[index].timestamp, point.timestamp);
    close(result.equity_curve[index].value, point.value, `equity[${index}]`);
    assert.equal(result.drawdown_curve[index].timestamp, point.timestamp);
    close(result.drawdown_curve[index].value, 0, `drawdown[${index}]`);
  }
  assert.equal(result.monthly_returns.length, 1);
  for (const [key, value] of Object.entries(expected.monthly_returns[0])) {
    if (typeof value === 'number') close(result.monthly_returns[0][key], value, `month.${key}`);
    else assert.equal(result.monthly_returns[0][key], value);
  }
  assert(result.trades[0].entry_price > 100, 'signal close must not fill entry');
  close(result.summary.total_pnl + result.summary.total_fees, expected.numbers.gross_pnl, 'net + fees = gross');
}

export function assertHistory(body, expected) {
  assert.equal(body.scope.currency, 'USDT'); assert.equal(body.scope.atomicSnapshot, false);
  assert.equal(body.scope.completenessChecked, true);
  assert.deepEqual(body.pagination, { offset: 0, limit: 50, returned: 1, total: 1, hasMore: false });
  assert.equal(body.stats.total, 1); assert.equal(body.stats.closed, 1); assert.equal(body.stats.open, 0);
  close(body.stats.totalPnl, expected.numbers.net_pnl, 'paper net');
  close(body.stats.grossPnl, expected.numbers.gross_pnl, 'paper gross');
  close(body.stats.totalFees, expected.numbers.fees, 'paper fees');
  close(body.stats.openFees, 0, 'paper open fees');
  close(body.trades[0].quantity, expected.numbers.quantity, 'base quantity');
  close(body.trades[0].quote_amount, expected.numbers.quote_amount, 'USDT notional');
}

export function assertReport(body, expected) {
  assert.equal(body.scope.currency, 'USDT'); assert.equal(body.scope.atomicSnapshot, false);
  assert.equal(body.summary.totalTrades, 1); assert.equal(body.summary.closedTrades, 1);
  assert.equal(body.summary.openPositions, 0); assert.equal(body.summary.profitFactor, null);
  close(body.summary.netPnl, expected.numbers.net_pnl, 'report net');
  close(body.summary.grossPnl, expected.numbers.gross_pnl, 'report gross');
  close(body.summary.totalFees, expected.numbers.fees, 'report fees');
  assert.equal(body.pairBreakdown.length, 1); assert.equal(body.strategyBreakdown.length, 1);
  close(body.pairBreakdown[0].pnl, expected.numbers.net_pnl, 'pair net');
  close(body.strategyBreakdown[0].pnl, expected.numbers.net_pnl, 'strategy net');
}

// RFC4180 state machine; unlike split(','), retains quotes, CRLF and newlines.
export function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (c === ',' && !quoted) { row.push(field); field = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  assert.equal(quoted, false, 'unbalanced CSV quote');
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function assertCsv(text, fixture, expected, basis = 'net') {
  assert(text.endsWith('\r\n'));
  const rows = parseCsv(text); assert.equal(rows.length, 2); assert.equal(rows[0].length, 18); assert.equal(rows[1].length, 18);
  const row = Object.fromEntries(rows[0].map((name, index) => [name, rows[1][index]]));
  assert.equal(row.pair, 'BTC/USDT'); assert.equal(row.pnl_basis, basis); assert.equal(row.status, 'closed');
  for (const [key, oracle] of Object.entries({ quantity_base: 'quantity', quote_amount_USDT: 'quote_amount',
    entry_price_USDT: 'entry_price', exit_price_USDT: 'exit_price', gross_pnl_USDT: 'gross_pnl',
    fees_USDT: 'fees', net_pnl_USDT: 'net_pnl', recorded_pnl_USDT: basis === 'net' ? 'net_pnl' : 'gross_pnl' })) {
    close(Number(row[key]), expected.numbers[oracle], key);
  }
  assert.equal(row.created_at_UTC, expected.trade.entry_date); assert.equal(row.closed_at_UTC, expected.trade.exit_date);
  assert.equal(row.updated_at_UTC, expected.trade.exit_date); assert.equal(row.exchange, 'synthetic-audit');
}

export function assertPdfText(text, expected) {
  const normalized = text.replace(/\s+/g, ' ').toLowerCase();
  for (const token of expected.pdf_tokens) assert(normalized.includes(token.toLowerCase()), `PDF missing: ${token}`);
  assert(!/\b(?:nan|infinity)\b/.test(normalized), 'non-finite numeric token');
}

// T1 can call after a real UI click and capture the actual API reply separately.
// No page.route()/fulfill() of /api/backtest/run: that would prove only rendering.
export async function assertPositiveScreen(page, expect, expected) {
  await expect(page.getByTestId('backtest-results')).toBeVisible();
  await expect(page.getByTestId('backtest-error')).toHaveCount(0);
  await expect(page.getByTestId('backtest-empty')).toHaveCount(0);
  await expect(page.getByTestId('result-p&l-net-simulé')).toContainText(expected.display.net);
  await expect(page.getByTestId('result-p&l-net-simulé')).toContainText(expected.display.percentage);
  await expect(page.getByTestId('result-sharpe-ratio')).toContainText(expected.display.sharpe);
  await expect(page.getByTestId('result-win-rate')).toContainText(expected.display.win_rate);
  await expect(page.getByTestId('result-max-drawdown')).toContainText('Profit Factor: Indéfini');
  await expect(page.getByTestId('backtest-results')).toContainText(`Frais simulés déjà inclus : ${expected.display.fees}`);
  await expect(page.getByTestId('backtest-results')).toContainText(expected.display.holding);
  await expect(page.getByRole('status')).toContainText('180 bougies de 4 h');
}
