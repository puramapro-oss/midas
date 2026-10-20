import { expect, it } from 'vitest';
import { assertMetaApiOpeningProtection, type MetaApiProtectionSpecification } from './metaapi-protection';

const specification: MetaApiProtectionSpecification = {
  allowedOrderTypes: ['SYMBOL_ORDER_MARKET', 'SYMBOL_ORDER_LIMIT', 'SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'],
  tradeMode: 'SYMBOL_TRADE_MODE_FULL', priceCalculationMode: 'SYMBOL_CALC_MODE_CFD',
  tickSize: .01, point: .01, stopsLevel: 10, freezeLevel: 0,
};
const quote = { bid: 50, ask: 50.02 };
const buy = { side: 'buy' as const, type: 'market' as const, expectedPrice: 50.02, stopLoss: 49.8, takeProfit: 50.5 };
const sell = { side: 'sell' as const, type: 'market' as const, expectedPrice: 50, stopLoss: 50.3, takeProfit: 49.8 };

it.each([buy, sell])('accepts declared, on-tick protection for $side without sending an order', request => {
  expect(() => assertMetaApiOpeningProtection(request, specification, quote)).not.toThrow();
});
it.each(['SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP', 'SYMBOL_ORDER_MARKET'])('blocks a missing %s capability', missing => {
  expect(() => assertMetaApiOpeningProtection(buy,
    { ...specification, allowedOrderTypes: specification.allowedOrderTypes.filter(type => type !== missing) }, quote))
    .toThrow('METAAPI_REQUIRED_PROTECTION_UNSUPPORTED');
});
it.each(['SYMBOL_TRADE_MODE_CLOSEONLY', 'SYMBOL_TRADE_MODE_DISABLED', undefined])('blocks unknown or restricted mode %s', tradeMode => {
  expect(() => assertMetaApiOpeningProtection(buy, { ...specification, tradeMode }, quote))
    .toThrow('METAAPI_REQUIRED_PROTECTION_UNSUPPORTED');
});
it.each([{ tickSize: 0 }, { point: undefined }, { stopsLevel: NaN }, { freezeLevel: -1 }])('fails closed on incomplete broker constraints %j', invalid => {
  expect(() => assertMetaApiOpeningProtection(buy, { ...specification, ...invalid }, quote))
    .toThrow('METAAPI_PROTECTION_SPECIFICATION_INVALID');
});
it('rejects futures valuation rather than applying a spot-like notional formula', () => {
  expect(() => assertMetaApiOpeningProtection(buy, { ...specification, priceCalculationMode: 'SYMBOL_CALC_MODE_FUTURES' }, quote))
    .toThrow('METAAPI_CONTRACT_VALUATION_UNSUPPORTED');
});
it.each([{ ...buy, stopLoss: 49.95 }, { ...sell, stopLoss: 50.05 },
  { ...buy, takeProfit: 50.05 }, { ...sell, takeProfit: 49.95 }])('checks both directional stop distances: %j', request => {
  expect(() => assertMetaApiOpeningProtection(request, specification, quote)).toThrow('METAAPI_PROTECTION_DISTANCE_INVALID');
});
it('refuses a fractional tick without silently rounding the protection', () => {
  expect(() => assertMetaApiOpeningProtection({ ...buy, stopLoss: 49.801 }, specification, quote))
    .toThrow('METAAPI_PROTECTION_TICK_INVALID');
});
it('allows stop distance zero only with correctly sided SL and TP', () => {
  expect(() => assertMetaApiOpeningProtection({ ...buy, stopLoss: 50 }, { ...specification, stopsLevel: 0 }, quote))
    .toThrow('METAAPI_PROTECTION_DISTANCE_INVALID');
});
it('checks the limit order entry against current market and distance', () => {
  expect(() => assertMetaApiOpeningProtection({ ...buy, type: 'limit', limitPrice: 50.01 }, specification, quote))
    .toThrow('METAAPI_LIMIT_DISTANCE_INVALID');
  expect(() => assertMetaApiOpeningProtection({ ...buy, type: 'limit', limitPrice: 49.9 }, specification, quote)).not.toThrow();
});
it.each([{ stopLoss: undefined }, { takeProfit: 0 }])('requires both explicit positive protections %j', invalid => {
  expect(() => assertMetaApiOpeningProtection({ ...buy, ...invalid }, specification, quote))
    .toThrow('METAAPI_PROTECTION_PRICE_INVALID');
});
