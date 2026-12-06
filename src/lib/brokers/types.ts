// =============================================================================
// MIDAS — Broker connectors: normalized contract
// Isolated module (src/lib/brokers/**). Never imported by trade-executor.ts,
// API routes, or middleware — see README.md in this directory. D2=A stays
// intact: no code path here is reachable from the live app.
// =============================================================================

export type BrokerKind = 'binance' | 'metaapi' | 'fundednext';

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit';

export type OrderStatus =
  | 'pending'
  | 'submitted'
  | 'partially_filled'
  | 'filled'
  | 'canceled'
  | 'rejected'
  | 'expired';

export interface Fill {
  price: number;
  quantity: number;
  fee: number;
  feeCurrency: string;
  timestamp: number;
}

export interface OrderRequest {
  /** Deterministic key — see idempotency.ts. Required: never auto-generated here. */
  clientOrderId: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price?: number;
}

export interface OrderResult {
  clientOrderId: string;
  brokerOrderId: string | null;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  status: OrderStatus;
  requestedQuantity: number;
  filledQuantity: number;
  remainingQuantity: number;
  averagePrice: number | null;
  fills: Fill[];
  fees: number;
  isPaper: true;
  updatedAt: number;
}

export interface SymbolInfo {
  symbol: string;
  pricePrecision: number;
  quantityPrecision: number;
  minQuantity: number;
  maxQuantity: number | null;
  minNotional: number;
  stepSize: number;
}

export interface MarketSnapshot {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  timestamp: number;
}

export interface AccountBalance {
  currency: string;
  free: number;
  used: number;
  total: number;
}

export interface AccountSnapshot {
  brokerKind: BrokerKind;
  accountId: string;
  balances: AccountBalance[];
  equity: number;
  timestamp: number;
}

export interface Position {
  symbol: string;
  side: OrderSide;
  quantity: number;
  entryPrice: number;
  unrealizedPnl: number;
}

export type DisconnectHandler = (reason: string) => void;

/**
 * Normalized contract every broker adapter (real or mock) implements.
 * All methods are paper/sandbox-safe by construction: no adapter in this
 * module is capable of routing a live order (see each connector's header).
 */
export interface BrokerConnector {
  readonly kind: BrokerKind;
  validateCredentials(): Promise<void>;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  onDisconnect(handler: DisconnectHandler): void;
  getAccountSnapshot(): Promise<AccountSnapshot>;
  getSymbolInfo(symbol: string): Promise<SymbolInfo>;
  getMarketSnapshot(symbol: string): Promise<MarketSnapshot>;
  placeOrder(request: OrderRequest): Promise<OrderResult>;
  getOrder(clientOrderId: string): Promise<OrderResult>;
  cancelOrder(clientOrderId: string): Promise<OrderResult>;
  getPositions(): Promise<Position[]>;
  closePosition(symbol: string): Promise<OrderResult>;
}
