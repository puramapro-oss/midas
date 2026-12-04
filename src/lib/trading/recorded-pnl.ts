export function parseRecordedAmount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string') return NaN;
  const decimal = value.trim();
  // Postgres amounts are decimal, never JavaScript hexadecimal/binary/octal literals.
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(decimal)) return NaN;
  const amount = Number(decimal);
  if (!Number.isFinite(amount) || (amount === 0 && /[1-9]/.test(decimal.split(/[eE]/)[0]))) return NaN;
  return amount;
}

/** Database trades store gross P&L and cumulative recorded fees separately.
 * This helper must not be applied to backtest trades, whose P&L is already net. */
export function netRecordedPnl(pnl: unknown, fees: unknown = 0): number | null {
  const gross = parseRecordedAmount(pnl);
  const cost = parseRecordedAmount(fees);
  const net = gross - cost;
  return Number.isFinite(gross) && Number.isFinite(cost) && cost >= 0 && Number.isFinite(net) ? net : null;
}
