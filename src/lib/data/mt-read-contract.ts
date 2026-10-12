/** Validation of already implemented MetaApi/FundedNext read responses.
 * Credential parsing and provisioning belong to the identity contract. */
import { BrokerValidationError } from '../brokers/errors.ts';

export interface MtAccountRead {
  balance: number;
  equity: number;
  currency: string;
  margin: number;
  freeMargin: number;
}
export function assertMtAccount(value: unknown): asserts value is MtAccountRead {
  if (!value || typeof value !== 'object') throw new BrokerValidationError('Invalid account response');
  const row = value as Record<string, unknown>;
  if (!['balance', 'equity', 'margin', 'freeMargin'].every(key => typeof row[key] === 'number' && Number.isFinite(row[key])) ||
      (row.margin as number) < 0 || typeof row.currency !== 'string' || !/^[A-Z0-9]{2,12}$/.test(row.currency)) {
    throw new BrokerValidationError('Invalid account amounts or currency');
  }
}

export function parseMtPrice(value: unknown, symbol: string, now = Date.now()) {
  if (!value || typeof value !== 'object') throw new BrokerValidationError('Invalid price response');
  const row = value as Record<string, unknown>;
  const providerSymbol = symbol.replace('/', '');
  const timestamp = typeof row.time === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(row.time) ? Date.parse(row.time) : NaN;
  if (row.symbol !== providerSymbol || typeof row.bid !== 'number' || typeof row.ask !== 'number' ||
      !Number.isFinite(row.bid) || !Number.isFinite(row.ask) || row.bid <= 0 || row.ask < row.bid ||
      !Number.isSafeInteger(timestamp) || timestamp > now + 5000 || timestamp < now - 120_000) {
    throw new BrokerValidationError('Invalid, mismatched or stale price response');
  }
  return { symbol, bid: row.bid, ask: row.ask, last: row.bid / 2 + row.ask / 2, timestamp,
    provider_symbol: providerSymbol, timestamp_basis: 'provider' as const, last_basis: 'midpoint' as const };
}
