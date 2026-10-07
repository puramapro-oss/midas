// =============================================================================
// MIDAS — MetaApi connector: sandbox fixtures (no network)
// =============================================================================

import type { AccountSnapshot, MarketSnapshot, SymbolInfo } from '../types.ts';

export const METAAPI_FIXTURE_SYMBOLS: Record<string, SymbolInfo> = {
  'EUR/USD': {
    symbol: 'EUR/USD',
    pricePrecision: 5,
    quantityPrecision: 2,
    minQuantity: 0.01,
    maxQuantity: 100,
    minNotional: 0,
    stepSize: 0.01,
  },
  'GBP/USD': {
    symbol: 'GBP/USD',
    pricePrecision: 5,
    quantityPrecision: 2,
    minQuantity: 0.01,
    maxQuantity: 100,
    minNotional: 0,
    stepSize: 0.01,
  },
};

export const METAAPI_FIXTURE_TICKERS: Record<string, { bid: number; ask: number; last: number }> = {
  'EUR/USD': { bid: 1.0821, ask: 1.0823, last: 1.0822 },
  'GBP/USD': { bid: 1.2634, ask: 1.2637, last: 1.2635 },
};

export function buildFixtureMarketSnapshot(symbol: string): MarketSnapshot {
  const ticker = METAAPI_FIXTURE_TICKERS[symbol];
  if (!ticker) throw new Error(`Aucune fixture MetaApi pour ${symbol}`);
  return { symbol, ...ticker, timestamp: Date.now() };
}

export function buildFixtureAccountSnapshot(accountId: string): AccountSnapshot {
  return {
    brokerKind: 'metaapi',
    accountId,
    balances: [{ currency: 'USD', free: 50_000, used: 0, total: 50_000 }],
    equity: 50_000,
    timestamp: Date.now(),
  };
}
