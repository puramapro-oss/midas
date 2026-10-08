// =============================================================================
// MIDAS — MetaApi connector: real sandbox-backed adapter
// Thin REST client over MetaApi Cloud's documented shape (no SDK dependency
// added). fetchImpl is injectable so tests never touch the network — the
// default points at a sandbox region and is only exercised once real
// per-user credentials arrive in a future phase. Order routing stays paper
// (paper-engine.ts) — see README.md.
// =============================================================================

import type { AuditSink } from '../audit.ts';
import { validateCredentials, type MetaApiCredentials } from '../credentials.ts';
import { BrokerAuthError, BrokerConnectionError, BrokerPrecisionError, BrokerTimeoutError, BrokerValidationError } from '../errors.ts';
import { generateClientOrderId, type IdempotencyStore } from '../idempotency.ts';
import { PaperOrderEngine } from '../paper-engine.ts';
import { createBrokerRateLimiter } from '../rate-limiter.ts';
import { withRetry } from '../retry.ts';
import type {
  AccountSnapshot,
  BrokerConnector,
  DisconnectHandler,
  MarketSnapshot,
  OrderRequest,
  OrderResult,
  Position,
  SymbolInfo,
} from '../types.ts';
import { METAAPI_FIXTURE_SYMBOLS } from './fixtures.ts';
import { DEFAULT_METAAPI_FILL_PLANNER, type MetaApiFillPlanner } from './mock.ts';

export type FetchImpl = typeof fetch;

export interface MetaApiConnectorOptions {
  userId: string;
  auditSink?: AuditSink;
  idempotencyStore?: IdempotencyStore;
  fillPlanner?: MetaApiFillPlanner;
  fetchImpl?: FetchImpl;
  baseUrl?: string;
  /** Request timeout — MetaApi REST calls must never hang the lifecycle. */
  timeoutMs?: number;
}

interface MetaApiAccountInformation {
  balance: number;
  equity: number;
  currency: string;
}

interface MetaApiPrice {
  bid: number;
  ask: number;
}

const DEFAULT_BASE_URL = 'https://mt-client-api-v1.sandbox.agiliumtrade.ai';
const DEFAULT_TIMEOUT_MS = 10_000;

export class MetaApiConnector implements BrokerConnector {
  readonly kind = 'metaapi' as const;
  private readonly credentials: MetaApiCredentials;
  private connected = false;
  private readonly disconnectHandlers: DisconnectHandler[] = [];
  private readonly engine: PaperOrderEngine;
  private readonly fillPlanner: MetaApiFillPlanner;
  private readonly fetchImpl: FetchImpl;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly options: MetaApiConnectorOptions;

  constructor(rawCredentials: unknown, options: MetaApiConnectorOptions) {
    this.options = options;
    this.credentials = validateCredentials('metaapi', rawCredentials);
    this.engine = new PaperOrderEngine('metaapi', options.userId, {
      auditSink: options.auditSink,
      idempotencyStore: options.idempotencyStore,
      rateLimiter: createBrokerRateLimiter('metaapi'),
    });
    this.fillPlanner = options.fillPlanner ?? DEFAULT_METAAPI_FILL_PLANNER;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async request<T>(path: string): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        headers: { 'auth-token': this.credentials.token },
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) throw new BrokerAuthError();
      if (!response.ok) throw new BrokerConnectionError(`MetaApi HTTP ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof BrokerAuthError || error instanceof BrokerConnectionError) throw error;
      if (error instanceof Error && error.name === 'AbortError') throw new BrokerTimeoutError();
      throw new BrokerConnectionError(error instanceof Error ? error.message : 'MetaApi unreachable');
    } finally {
      clearTimeout(timeout);
    }
  }

  async validateCredentials(): Promise<void> {
    await withRetry(() => this.request<MetaApiAccountInformation>(`/users/current/accounts/${this.credentials.accountId}/account-information`));
    await this.options.auditSink?.record({
      type: 'credentials_validated',
      brokerKind: 'metaapi',
      userId: this.options.userId,
      timestamp: Date.now(),
      details: {},
    });
  }

  async connect(): Promise<void> {
    await this.validateCredentials();
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    for (const handler of this.disconnectHandlers) handler('manual_disconnect');
  }

  isConnected(): boolean {
    return this.connected;
  }

  onDisconnect(handler: DisconnectHandler): void {
    this.disconnectHandlers.push(handler);
  }

  async getAccountSnapshot(): Promise<AccountSnapshot> {
    if (!this.connected) throw new BrokerConnectionError();
    const info = await withRetry(() =>
      this.request<MetaApiAccountInformation>(`/users/current/accounts/${this.credentials.accountId}/account-information`),
    );
    return {
      brokerKind: 'metaapi',
      accountId: this.credentials.accountId,
      balances: [{ currency: info.currency, free: info.balance, used: info.equity - info.balance, total: info.equity }],
      equity: info.equity,
      timestamp: Date.now(),
    };
  }

  async getSymbolInfo(symbol: string): Promise<SymbolInfo> {
    const info = METAAPI_FIXTURE_SYMBOLS[symbol];
    if (!info) throw new BrokerValidationError(`Symbole inconnu: ${symbol}`);
    return info;
  }

  async getMarketSnapshot(symbol: string): Promise<MarketSnapshot> {
    if (!this.connected) throw new BrokerConnectionError();
    const encodedSymbol = encodeURIComponent(symbol.replace('/', ''));
    const price = await withRetry(() =>
      this.request<MetaApiPrice>(`/users/current/accounts/${this.credentials.accountId}/symbols/${encodedSymbol}/current-price`),
    );
    return { symbol, bid: price.bid, ask: price.ask, last: (price.bid + price.ask) / 2, timestamp: Date.now() };
  }

  async placeOrder(request: OrderRequest): Promise<OrderResult> {
    if (!this.connected) throw new BrokerConnectionError();
    const info = await this.getSymbolInfo(request.symbol);
    if (request.quantity < info.minQuantity) {
      throw new BrokerPrecisionError(`Volume sous le minimum broker (${info.minQuantity})`);
    }
    const ticker = await this.getMarketSnapshot(request.symbol);
    const price = request.price ?? ticker.last;
    const plan = this.fillPlanner(request, price);
    return this.engine.submit(request, plan);
  }

  async getOrder(clientOrderId: string): Promise<OrderResult> {
    return this.engine.get(clientOrderId);
  }

  async cancelOrder(clientOrderId: string): Promise<OrderResult> {
    return this.engine.cancel(clientOrderId);
  }

  async getPositions(): Promise<Position[]> {
    if (!this.connected) throw new BrokerConnectionError();
    const positions: Position[] = [];
    for (const open of this.engine.getOpenPositions()) {
      const ticker = await this.getMarketSnapshot(open.symbol);
      const direction = open.side === 'buy' ? 1 : -1;
      positions.push({
        symbol: open.symbol,
        side: open.side,
        quantity: open.quantity,
        entryPrice: open.entryPrice,
        unrealizedPnl: (ticker.last - open.entryPrice) * open.quantity * direction,
      });
    }
    return positions;
  }

  async closePosition(symbol: string): Promise<OrderResult> {
    if (!this.connected) throw new BrokerConnectionError();
    const open = this.engine.getOpenPosition(symbol);
    if (!open) throw new BrokerValidationError(`Aucune position ouverte pour ${symbol}`);
    const closeSide = open.side === 'buy' ? 'sell' : 'buy';
    const clientOrderId = generateClientOrderId(this.options.userId, `close-${symbol}-${Date.now()}`);
    return this.placeOrder({ clientOrderId, symbol, side: closeSide, type: 'market', quantity: open.quantity });
  }
}
