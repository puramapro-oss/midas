import { MAX_RECORDED_POSITIONS, RecordedHistoryError, escapeTradeCsv, recordedTimestamp, recordedTradeDto, summarizeRecordedTrades, type RecordedTrade } from './recorded-performance.ts';

export function recordedScope(asOf: number) {
  return { mode: 'paper' as const, currency: 'USDT' as const, asOf: new Date(asOf).toISOString(),
    pnlBasis: 'realized_net_of_recorded_fees' as const, completenessChecked: true as const,
    atomicSnapshot: false as const, maximumPositions: MAX_RECORDED_POSITIONS };
}
export function recordedPagination(params: URLSearchParams) {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const values = params.getAll(name), text = values[0];
    if (values.length > 1 || (text !== undefined && !/^(0|[1-9]\d*)$/.test(text))) throw new RecordedHistoryError('INVALID_QUERY');
    const value = text === undefined ? fallback : Number(text);
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new RecordedHistoryError('INVALID_QUERY');
    return value;
  };
  return { offset: integer('offset', 0, 0, MAX_RECORDED_POSITIONS), limit: integer('limit', 50, 1, 100) };
}
export function paperHistoryResponse(trades: RecordedTrade[], asOf: number, page: { offset: number; limit: number }) {
  const summary = summarizeRecordedTrades(trades, asOf);
  const rows = trades.map(t => recordedTradeDto(t, asOf)).sort((a, b) => recordedTimestamp(b.created_at) - recordedTimestamp(a.created_at) || a.id.localeCompare(b.id));
  const count = (status: string) => rows.filter(t => t.status === status).length;
  const openFees = rows.filter(t => t.status === 'open').reduce((sum, t) => sum + t.fees, 0);
  if (!Number.isFinite(openFees)) throw new RecordedHistoryError('INVALID_HISTORY');
  const result = rows.slice(page.offset, page.offset + page.limit);
  return { trades: result, stats: { total: rows.length, open: count('open'), closed: summary.totalTrades,
    cancelled: count('cancelled'), error: count('error'), wins: summary.winningTrades, losses: summary.losingTrades,
    breakeven: summary.breakevenTrades, winRate: summary.winRate, totalPnl: summary.totalPnl,
    grossPnl: summary.grossPnl, totalFees: summary.totalFees, openFees },
    pagination: { ...page, returned: result.length, total: rows.length, hasMore: page.offset + result.length < rows.length }, scope: recordedScope(asOf) };
}

/** No filter = full history. Any date filter selects CLOSED positions by closed_at.
 * from is inclusive; timestamp to is exclusive; date-only to includes that UTC day. */
export function recordedPeriod(params: URLSearchParams, asOf: number) {
  const parse = (name: 'from' | 'to', fallback: number) => {
    const values = params.getAll(name);
    if (values.length > 1) throw new RecordedHistoryError('INVALID_QUERY');
    if (!values.length) return fallback;
    const value = values[0], day = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const time = recordedTimestamp(day ? value + 'T00:00:00Z' : value);
    if (!Number.isFinite(time)) throw new RecordedHistoryError('INVALID_QUERY');
    return time + (day && name === 'to' ? 86400000 : 0);
  };
  const active = params.has('from') || params.has('to');
  const from = parse('from', 0), to = parse('to', asOf + 1);
  if (from >= to || from > asOf) throw new RecordedHistoryError('INVALID_QUERY');
  return { active, from, to, basis: active ? 'closed_at' : 'all_history',
    startInclusive: new Date(from).toISOString(), endExclusive: new Date(to).toISOString() };
}
export function selectRecordedPeriod(trades: RecordedTrade[], period: ReturnType<typeof recordedPeriod>) {
  return period.active ? trades.filter(t => t.status === 'closed' && recordedTimestamp(t.closed_at) >= period.from && recordedTimestamp(t.closed_at) < period.to) : trades;
}
export function buildRecordedReport(trades: RecordedTrade[], asOf: number) {
  const summary = summarizeRecordedTrades(trades, asOf);
  const closed = trades.filter(t => t.status === 'closed').map(t => recordedTradeDto(t, asOf));
  const byPnl = [...closed].sort((a, b) => b.netPnl! - a.netPnl! || a.id.localeCompare(b.id));
  // Reuse the SAME summary for each group; do not reimplement gross/net rules.
  const group = (key: 'pair' | 'strategy') => [...new Set(closed.map(t => t[key]))].sort().map(name => {
    const s = summarizeRecordedTrades(closed.filter(t => t[key] === name), asOf);
    return { [key]: name, trades: s.totalTrades, pnl: s.totalPnl, grossPnl: s.grossPnl, fees: s.totalFees, winRate: s.winRate };
  });
  const extreme = (row: typeof closed[number] | undefined) => row ? { pair: row.pair, pnl: row.netPnl! } : null;
  return { generatedAt: new Date(asOf).toISOString(), scope: recordedScope(asOf),
    summary: { ...summary, recentTrades: undefined, totalTrades: trades.length, closedTrades: summary.totalTrades,
      openPositions: trades.filter(t => t.status === 'open').length, netPnl: summary.totalPnl },
    bestTrade: extreme(byPnl[0]), worstTrade: extreme(byPnl.at(-1)),
    strategyBreakdown: group('strategy'), pairBreakdown: group('pair') };
}
export function recordedCsv(trades: RecordedTrade[], asOf: number) {
  // Validate the entire selected financial scope before producing any output.
  summarizeRecordedTrades(trades, asOf);
  const headers = ['id', 'pair', 'side', 'strategy', 'quantity_base', 'quote_amount_USDT', 'entry_price_USDT', 'exit_price_USDT', 'recorded_pnl_USDT', 'pnl_basis', 'gross_pnl_USDT', 'fees_USDT', 'net_pnl_USDT', 'status', 'exchange', 'created_at_UTC', 'updated_at_UTC', 'closed_at_UTC'];
  const rows = trades.map(raw => {
    const t = recordedTradeDto(raw, asOf);
    return [t.id, t.pair, t.side, t.strategy, t.quantity, t.quote_amount, t.entry_price, t.exit_price, t.recordedPnl, t.pnlBasis, t.grossPnl, t.fees, t.netPnl, t.status, t.exchange, t.created_at, t.updated_at, t.closed_at].map(escapeTradeCsv).join(',');
  });
  return [headers.map(escapeTradeCsv).join(','), ...rows].join('\r\n') + '\r\n';
}
