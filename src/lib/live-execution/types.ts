export type LiveProvider = 'kraken' | 'metaapi';

export function isLiveProvider(value: unknown): value is LiveProvider {
  return value === 'kraken' || value === 'metaapi';
}
export type ExecutionState = 'prepared' | 'submitted' | 'unknown' | 'confirmed' | 'rejected' | 'canceled';

/** Server-resolved identity. Never accepted from a browser request. */
export interface ExecutionAccountScope {
  ownerId: string;
  provider: LiveProvider;
  accountId: string;
  environment: 'demo' | 'real';
}

export interface LiveExecutionIntent {
  accountScope?: ExecutionAccountScope;
  idempotencyKey: string;
  ownerId: string;
  credentialOwnerId: string;
  provider: LiveProvider;
  symbol: string;
  side: 'buy' | 'sell';
  type: 'market' | 'limit';
  quantity: number;
  leverage?: number;
  limitPrice?: number;
  stopLoss: number;
  takeProfit: number;
  expectedPrice: number;
  operation?: 'open' | 'close';
  closeMode?: 'full' | 'partial';
  providerPositionId?: string;
}

export interface RiskContext {
  accountScope?: ExecutionAccountScope;
  now: number;
  marketObservedAt: number;
  /** Positive server-observed upper price for exposure; never taken from the request. */
  referencePrice: number;
  killSwitch: 'armed' | 'clear' | 'unavailable';
  killSwitchObservedAt: number;
  tradingPermission: 'enabled' | 'disabled' | 'unknown';
  userEmergencyStop: boolean;
  withdrawalsEnabled: boolean;
  credentialProvider: LiveProvider;
  quantityMultiplier: number;
  /** Signed local position for the requested provider/symbol. Zero means no position. */
  positionSignedQuantity: number;
  /** Provider position id when the provider distinguishes positions from orders. */
  providerPositionId?: string;
  currentExposure: number;
  dailyLoss: number;
  openPositions: number;
  observedSpreadBps: number;
  estimatedSlippageBps: number;
  limits: { maxOrderNotional: number; maxExposure: number; maxDailyLoss: number; maxOpenPositions: number; maxLeverage: number;
    maxDataAgeMs: number; maxSpreadBps: number; maxSlippageBps: number };
}

export interface ProviderReceipt {
  providerOrderId?: string;
  providerPositionId?: string;
  clientOrderId: string;
  status: 'submitted' | 'open' | 'partially_filled' | 'filled' | 'rejected' | 'canceled' | 'unknown';
  filledQuantity?: number;
  averagePrice?: number;
  fees?: number;
  observedAt: number;
}

export interface LiveExecutionRecord {
  intent: LiveExecutionIntent;
  state: ExecutionState;
  providerOrderId?: string;
  receipt?: ProviderReceipt;
  updatedAt: number;
}

export interface LiveExecutionLedger {
  readonly accountScope?: ExecutionAccountScope;
  prepare(key: string, intent: LiveExecutionIntent): Promise<{ inserted: boolean; record: LiveExecutionRecord }>;
  mark(key: string, state: ExecutionState, receipt?: ProviderReceipt): Promise<LiveExecutionRecord>;
}

export interface LiveExecutionAdapter {
  readonly accountScope?: ExecutionAccountScope;
  submit(intent: LiveExecutionIntent): Promise<ProviderReceipt>;
  reconcile(record: LiveExecutionRecord): Promise<ProviderReceipt>;
  cancel?(record: LiveExecutionRecord): Promise<ProviderReceipt>;
}

export type ExecutionResult = { state: ExecutionState; receipt?: ProviderReceipt; replayed: boolean; reason?: string };
