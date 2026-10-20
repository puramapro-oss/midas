/** Broker constraints are mandatory for new exposure; never inferred from a model. */
export type MetaApiProtectionSpecification = {
  allowedOrderTypes: string[];
  tradeMode?: string;
  priceCalculationMode?: string;
  tickSize?: number;
  point?: number;
  stopsLevel?: number;
  freezeLevel?: number;
};

export function assertMetaApiOpeningProtection(
  request: { side: 'buy' | 'sell'; type?: 'market' | 'limit'; limitPrice?: number;
    expectedPrice: number; stopLoss?: number; takeProfit?: number },
  specification: MetaApiProtectionSpecification,
  quote: { bid: number; ask: number },
): void {
  const type = request.type ?? (request.limitPrice === undefined ? 'market' : 'limit');
  const allowed = new Set(specification.allowedOrderTypes);
  if (specification.tradeMode !== 'SYMBOL_TRADE_MODE_FULL' ||
      !allowed.has(type === 'limit' ? 'SYMBOL_ORDER_LIMIT' : 'SYMBOL_ORDER_MARKET') ||
      !allowed.has('SYMBOL_ORDER_SL') || !allowed.has('SYMBOL_ORDER_TP')) {
    throw new Error('METAAPI_REQUIRED_PROTECTION_UNSUPPORTED');
  }
  // These linear contracts use volume * contractSize * price in profit currency.
  // Futures/bonds/options require a different valuation; do not understate them.
  if (!['SYMBOL_CALC_MODE_FOREX', 'SYMBOL_CALC_MODE_FOREX_NO_LEVERAGE', 'SYMBOL_CALC_MODE_CFD',
    'SYMBOL_CALC_MODE_CFDINDEX', 'SYMBOL_CALC_MODE_CFDLEVERAGE', 'SYMBOL_CALC_MODE_EXCH_STOCKS']
    .includes(specification.priceCalculationMode ?? '')) {
    throw new Error('METAAPI_CONTRACT_VALUATION_UNSUPPORTED');
  }
  const { tickSize, point, stopsLevel, freezeLevel } = specification;
  if (![tickSize, point].every(value => typeof value === 'number' && Number.isFinite(value) && value > 0) ||
      ![stopsLevel, freezeLevel].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0)) {
    throw new Error('METAAPI_PROTECTION_SPECIFICATION_INVALID');
  }
  const { stopLoss, takeProfit } = request;
  const entry = type === 'limit' ? request.limitPrice : (request.side === 'buy' ? quote.ask : quote.bid);
  if (![stopLoss, takeProfit, entry, quote.bid, quote.ask, request.expectedPrice]
    .every(value => typeof value === 'number' && Number.isFinite(value) && value > 0) || quote.ask < quote.bid) {
    throw new Error('METAAPI_PROTECTION_PRICE_INVALID');
  }
  // Never round a stop toward the market or silently change the user's intent.
  for (const value of [stopLoss!, takeProfit!, ...(type === 'limit' ? [entry!] : [])]) {
    const ticks = value / tickSize!;
    if (!Number.isSafeInteger(Math.round(ticks)) || Math.abs(ticks - Math.round(ticks)) > 1e-7) {
      throw new Error('METAAPI_PROTECTION_TICK_INVALID');
    }
  }
  const distance = stopsLevel! * point!;
  if (!Number.isFinite(distance)) throw new Error('METAAPI_PROTECTION_SPECIFICATION_INVALID');
  const epsilon = tickSize! * 1e-8;
  const trigger = request.side === 'buy' ? quote.bid : quote.ask;
  const stopGap = request.side === 'buy' ? Math.min(trigger, entry!) - stopLoss! : stopLoss! - Math.max(trigger, entry!);
  const profitGap = request.side === 'buy' ? takeProfit! - Math.max(trigger, entry!) : Math.min(trigger, entry!) - takeProfit!;
  if (stopGap <= 0 || profitGap <= 0 || stopGap + epsilon < distance || profitGap + epsilon < distance) {
    throw new Error('METAAPI_PROTECTION_DISTANCE_INVALID');
  }
  if (type === 'limit') {
    const entryGap = request.side === 'buy' ? quote.ask - entry! : entry! - quote.bid;
    if (entryGap <= 0 || entryGap + epsilon < distance) throw new Error('METAAPI_LIMIT_DISTANCE_INVALID');
  }
}
