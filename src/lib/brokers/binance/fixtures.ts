// =============================================================================
// MIDAS — Binance connector: sandbox fixtures (no network)
// =============================================================================

import type { AccountSnapshot, MarketSnapshot, SymbolInfo } from '../types.ts';

export const BINANCE_FIXTURE_SYMBOLS: Record<string, SymbolInfo> = {
  'BTC/USDT': {
    symbol: 'BTC/USDT',
    pricePrecision: 2,
    quantityPrecision: 5,
    minQuantity: 0.00001,
    maxQuantity: 9000,
    minNotional: 5,
    stepSize: 0.00001,
  },
  'ETH/USDT': {
    symbol: 'ETH/USDT',
    pricePrecision: 2,
    quantityPrecision: 4,
    minQuantity: 0.0001,
    maxQuantity: 90000,
    minNotional: 5,
    stepSize: 0.0001,
  },
};

export const BINANCE_FIXTURE_TICKERS: Record<string, { bid: number; ask: number; last: number }> = {
  'BTC/USDT': { bid: 64_210.5, ask: 64_212.1, last: 64_211.2 },
  'ETH/USDT': { bid: 3_120.4, ask: 3_120.9, last: 3_120.6 },
};

export function buildFixtureMarketSnapshot(symbol: string): MarketSnapshot {
  const ticker = BINANCE_FIXTURE_TICKERS[symbol];
  if (!ticker) throw new Error(`Aucune fixture Binance pour ${symbol}`);
  return { symbol, ...ticker, timestamp: Date.now() };
}

export function buildFixtureAccountSnapshot(accountId: string): AccountSnapshot {
  return {
    brokerKind: 'binance',
    accountId,
    balances: [
      { currency: 'USDT', free: 10_000, used: 0, total: 10_000 },
      { currency: 'BTC', free: 0, used: 0, total: 0 },
    ],
    equity: 10_000,
    timestamp: Date.now(),
  };
}
