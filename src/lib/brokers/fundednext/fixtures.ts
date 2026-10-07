// =============================================================================
// MIDAS — FundedNext connector: sandbox fixtures (no network)
// =============================================================================

import type { AccountSnapshot, MarketSnapshot, SymbolInfo } from '../types.ts';

export const FUNDEDNEXT_FIXTURE_SYMBOLS: Record<string, SymbolInfo> = {
  'EUR/USD': {
    symbol: 'EUR/USD',
    pricePrecision: 5,
    quantityPrecision: 2,
    minQuantity: 0.01,
    maxQuantity: 40,
    minNotional: 0,
    stepSize: 0.01,
  },
};

export const FUNDEDNEXT_FIXTURE_TICKERS: Record<string, { bid: number; ask: number; last: number }> = {
  'EUR/USD': { bid: 1.0821, ask: 1.0823, last: 1.0822 },
};

export function buildFixtureMarketSnapshot(symbol: string): MarketSnapshot {
  const ticker = FUNDEDNEXT_FIXTURE_TICKERS[symbol];
  if (!ticker) throw new Error(`Aucune fixture FundedNext pour ${symbol}`);
  return { symbol, ...ticker, timestamp: Date.now() };
}

export function buildFixtureAccountSnapshot(accountId: string, initialBalance = 100_000): AccountSnapshot {
  return {
    brokerKind: 'fundednext',
    accountId,
    balances: [{ currency: 'USD', free: initialBalance, used: 0, total: initialBalance }],
    equity: initialBalance,
    timestamp: Date.now(),
  };
}
