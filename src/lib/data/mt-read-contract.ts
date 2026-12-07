/** Validation of already implemented MetaApi/FundedNext read responses.
 * Credential parsing and provisioning belong to the identity contract. */
import { BrokerValidationError } from '../brokers/errors.ts';

export interface MtAccountRead {
  balance: number;
  equity: number;
  /** Broker credit. Required and explicit: a missing value is not own funds of zero. */
  credit: number;
  currency: string;
  margin: number;
  freeMargin: number;
  /** Present on MetaApi account-information responses; checked by server readiness. */
  server?: string;
  platform?: 'mt4' | 'mt5';
  type?: string;
  tradeAllowed?: boolean;
  investorMode?: boolean;
}

export interface MtProvisioningRead {
  id: string;
  name: string;
  server: string;
  platform: 'mt4' | 'mt5';
  state: string;
  connectionStatus: string;
}

export interface MtDealRead {
  id: string;
  positionId: string | null;
  orderId: string | null;
  type: string;
  symbol: string | null;
  volume: number;
  price: number;
  profit: number;
  commission: number;
  swap: number;
  timestamp: number;
}
export function assertMtAccount(value: unknown): asserts value is MtAccountRead {
  if (!value || typeof value !== 'object') throw new BrokerValidationError('Invalid account response');
  const row = value as Record<string, unknown>;
  if (!['balance', 'equity', 'margin', 'freeMargin', 'credit'].every(key => typeof row[key] === 'number' && Number.isFinite(row[key])) ||
      (row.margin as number) < 0 || (row.credit as number) < 0 || (row.equity as number) < (row.credit as number) ||
      typeof row.currency !== 'string' || !/^[A-Z0-9]{2,12}$/.test(row.currency)) {
    throw new BrokerValidationError('Invalid account amounts or currency');
  }
  if ((row.server !== undefined && typeof row.server !== 'string') ||
      (row.platform !== undefined && row.platform !== 'mt4' && row.platform !== 'mt5') ||
      (row.type !== undefined && typeof row.type !== 'string') ||
      (row.tradeAllowed !== undefined && typeof row.tradeAllowed !== 'boolean') ||
      (row.investorMode !== undefined && typeof row.investorMode !== 'boolean')) {
    throw new BrokerValidationError('Invalid account identity or permissions');
  }
}

export class BrokerStaleQuoteError extends BrokerValidationError {
  readonly observedAt: number;
  readonly maxAgeMs = 120_000;
  constructor(observedAt: number) {
    super('Market quote is stale');
    this.name = 'BrokerStaleQuoteError';
    this.observedAt = observedAt;
  }
}

export function parseMtPrice(value: unknown, symbol: string, now = Date.now()) {
  if (!value || typeof value !== 'object') throw new BrokerValidationError('Invalid price response');
  const row = value as Record<string, unknown>;
  const providerSymbol = symbol.replace('/', '');
  const timestamp = typeof row.time === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(row.time) ? Date.parse(row.time) : NaN;
  if (row.symbol !== providerSymbol || typeof row.bid !== 'number' || typeof row.ask !== 'number' ||
      !Number.isFinite(row.bid) || !Number.isFinite(row.ask) || row.bid <= 0 || row.ask < row.bid ||
      !Number.isFinite(now) || !Number.isSafeInteger(timestamp) || timestamp > now + 5000) {
    throw new BrokerValidationError('Invalid or mismatched price response');
  }
  if (timestamp < now - 120_000) throw new BrokerStaleQuoteError(timestamp);
  return { symbol, bid: row.bid, ask: row.ask, last: row.bid / 2 + row.ask / 2, timestamp,
    provider_symbol: providerSymbol, timestamp_basis: 'provider' as const, last_basis: 'midpoint' as const };
}

export function parseMtProvisioning(value: unknown): MtProvisioningRead {
  if (!value || typeof value !== 'object') throw new BrokerValidationError('Invalid provisioning response');
  const row = value as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id : typeof row._id === 'string' ? row._id : '';
  const platform = typeof row.platform === 'string'
    ? row.platform.toLowerCase()
    : row.version === 4 ? 'mt4' : row.version === 5 ? 'mt5' : '';
  if (!id || typeof row.name !== 'string' || typeof row.server !== 'string' ||
      (platform !== 'mt4' && platform !== 'mt5') || typeof row.state !== 'string' ||
      typeof row.connectionStatus !== 'string') {
    throw new BrokerValidationError('Invalid provisioning identity or connection state');
  }
  return { id, name: row.name, server: row.server, platform,
    state: row.state, connectionStatus: row.connectionStatus };
}

export function parseMtPositions(value: unknown): import('../brokers/types.ts').Position[] {
  if (!Array.isArray(value)) throw new BrokerValidationError('Invalid positions response');
  return value.map((entry) => {
    if (!entry || typeof entry !== 'object') throw new BrokerValidationError('Invalid position response');
    const row = entry as Record<string, unknown>;
    const side = row.type === 'POSITION_TYPE_BUY' ? 'buy' : row.type === 'POSITION_TYPE_SELL' ? 'sell' : null;
    if (!side || typeof row.symbol !== 'string' || typeof row.volume !== 'number' || row.volume <= 0 ||
        typeof row.openPrice !== 'number' || row.openPrice <= 0 || typeof row.unrealizedProfit !== 'number' ||
        ![row.volume, row.openPrice, row.unrealizedProfit].every(Number.isFinite)) {
      throw new BrokerValidationError('Invalid position amounts or type');
    }
    return { symbol: row.symbol, side, quantity: row.volume, entryPrice: row.openPrice,
      unrealizedPnl: row.unrealizedProfit };
  });
}

export function parseMtDeals(value: unknown): MtDealRead[] {
  const rows = Array.isArray(value) ? value : value && typeof value === 'object' && Array.isArray((value as { deals?: unknown }).deals)
    ? (value as { deals: unknown[] }).deals : null;
  if (!rows) throw new BrokerValidationError('Invalid deals response');
  return rows.map((entry) => {
    if (!entry || typeof entry !== 'object') throw new BrokerValidationError('Invalid deal response');
    const row = entry as Record<string, unknown>;
    const timestamp = typeof row.time === 'string' ? Date.parse(row.time) : NaN;
    const numeric = ['volume', 'price', 'profit', 'commission', 'swap'] as const;
    if (typeof row.id !== 'string' || typeof row.type !== 'string' || !Number.isSafeInteger(timestamp) ||
        numeric.some((key) => typeof row[key] !== 'number' || !Number.isFinite(row[key]))) {
      throw new BrokerValidationError('Invalid deal identity, time or amounts');
    }
    return { id: row.id, positionId: typeof row.positionId === 'string' ? row.positionId : null,
      orderId: typeof row.orderId === 'string' ? row.orderId : null, type: row.type,
      symbol: typeof row.symbol === 'string' ? row.symbol : null, volume: row.volume as number,
      price: row.price as number, profit: row.profit as number, commission: row.commission as number,
      swap: row.swap as number, timestamp };
  });
}
