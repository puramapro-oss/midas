// =============================================================================
// MIDAS — Broker connectors: barrel export
// This file (and everything under src/lib/brokers/**) is NOT imported by
// src/app/**, trade-executor.ts, or middleware.ts. See README.md.
// =============================================================================

export * from './types.ts';
export * from './errors.ts';
export * from './credentials.ts';
export * from './idempotency.ts';
export * from './retry.ts';
export * from './rate-limiter.ts';
export * from './reconciliation.ts';
export * from './audit.ts';
export * from './stream.ts';
export * from './paper-engine.ts';

export { BinanceConnector } from './binance/connector.ts';
export { MockBinanceConnector, DEFAULT_FILL_PLANNER } from './binance/mock.ts';
export type { FillPlanner } from './binance/mock.ts';

export { MetaApiConnector } from './metaapi/connector.ts';
export { MockMetaApiConnector, DEFAULT_METAAPI_FILL_PLANNER } from './metaapi/mock.ts';
export type { MetaApiFillPlanner } from './metaapi/mock.ts';

export { FundedNextConnector } from './fundednext/connector.ts';
export { MockFundedNextConnector, DEFAULT_FUNDEDNEXT_FILL_PLANNER } from './fundednext/mock.ts';
export type { FundedNextFillPlanner } from './fundednext/mock.ts';
export * from './fundednext/rules.ts';
