type NumericMap = Record<string, number | undefined>;

export interface KrakenOrder {
  id?: string;
  clientOrderId?: string;
  symbol?: string;
  timestamp?: number;
  status?: string;
  side?: string;
  type?: string;
  amount?: number;
  filled?: number;
  price?: number;
}

export interface KrakenTrade {
  id?: string;
  order?: string;
  symbol?: string;
  timestamp?: number;
  side?: string;
  amount?: number;
  price?: number;
  cost?: number;
  fee?: { cost?: number; currency?: string };
}

export interface KrakenMarket {
  symbol?: string;
  active?: boolean;
  precision?: { amount?: number; price?: number };
  limits?: { amount?: { min?: number }; cost?: { min?: number } };
}

export interface KrakenReadonlyClient {
  loadMarkets(): Promise<unknown>;
  fetchBalance(): Promise<{ total?: NumericMap; timestamp?: number }>;
  fetchOpenOrders(symbol?: string, since?: number, limit?: number, params?: Record<string, unknown>): Promise<KrakenOrder[]>;
  fetchClosedOrders(symbol?: string, since?: number, limit?: number, params?: Record<string, unknown>): Promise<KrakenOrder[]>;
  fetchMyTrades(symbol?: string, since?: number, limit?: number, params?: Record<string, unknown>): Promise<KrakenTrade[]>;
  market(symbol: string): KrakenMarket;
  close(): Promise<unknown>;
}

export interface KrakenPageRequest {
  symbol?: string;
  since?: number;
  limit?: number;
  offset?: number;
}

export interface KrakenReadonlyPage<T> {
  rows: T[];
  observedAt: string;
  offset: number;
  nextOffset: number | null;
  complete: boolean;
}

export interface KrakenNormalizedOrder {
  id: string;
  clientOrderId: string | null;
  symbol: string;
  timestamp: number | null;
  status: string;
  side: string;
  type: string;
  amount: number;
  filled: number;
  price: number | null;
}

export interface KrakenNormalizedTrade {
  id: string;
  orderId: string | null;
  symbol: string;
  timestamp: number;
  side: string;
  amount: number;
  price: number;
  cost: number;
  fee: { cost: number; currency: string } | null;
}

export interface KrakenAssetPosition {
  asset: string;
  total: number;
}

export interface KrakenSymbolPrecision {
  symbol: string;
  amount: number;
  price: number;
  minimumAmount: number | null;
  minimumCost: number | null;
}

export interface KrakenReadonlyAuditEvent {
  operation: string;
  outcome: 'success' | 'failure';
  code?: string;
  observedAt: string;
}

export interface KrakenReadonlyConnectorOptions {
  timeoutMs?: number;
  maxAttempts?: number;
  clockSkewMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  audit?: (event: KrakenReadonlyAuditEvent) => void;
  clientFactory?: (credentials: { apiKey: string; secret: string; testnet: false }) => KrakenReadonlyClient;
}
