// =============================================================================
// MIDAS — Binance connector: offline mock (fixtures only, no network)
// =============================================================================

import type { AuditSink } from '../audit.ts';
import { BrokerAuthError, BrokerConnectionError, BrokerPrecisionError, BrokerValidationError } from '../errors.ts';
import { validateCredentials, type BinanceCredentials } from '../credentials.ts';
import { generateClientOrderId, type IdempotencyStore } from '../idempotency.ts';
import { PaperOrderEngine, type FillPlan } from '../paper-engine.ts';
import { createBrokerRateLimiter } from '../rate-limiter.ts';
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
import { buildFixtureAccountSnapshot, buildFixtureMarketSnapshot, BINANCE_FIXTURE_SYMBOLS } from './fixtures.ts';

export type FillPlanner = (request: OrderRequest, price: number) => FillPlan;

export const DEFAULT_FILL_PLANNER: FillPlanner = (request, price) => [{ quantity: request.quantity, price }];

export interface MockBinanceConnectorOptions {
  userId: string;
  auditSink?: AuditSink;
  idempotencyStore?: IdempotencyStore;
  fillPlanner?: FillPlanner;
  /** Set true to make validateCredentials() reject, simulating wrong keys. */
  rejectCredentials?: boolean;
}

export class MockBinanceConnector implements BrokerConnector {
  readonly kind = 'binance' as const;
  private connected = false;
  private readonly disconnectHandlers: DisconnectHandler[] = [];
  private readonly engine: PaperOrderEngine;
  private readonly fillPlanner: FillPlanner;
  private readonly options: MockBinanceConnectorOptions;

  constructor(rawCredentials: unknown, options: MockBinanceConnectorOptions) {
    this.options = options;
    const credentials: BinanceCredentials = validateCredentials('binance', rawCredentials);
    if (!credentials.testnet) {
      throw new BrokerValidationError('MockBinanceConnector: testnet uniquement à ce stade (aucun trade live).');
    }
    this.engine = new PaperOrderEngine('binance', options.userId, {
      auditSink: options.auditSink,
      idempotencyStore: options.idempotencyStore,
      rateLimiter: createBrokerRateLimiter('binance'),
    });
    this.fillPlanner = options.fillPlanner ?? DEFAULT_FILL_PLANNER;
  }

  async validateCredentials(): Promise<void> {
    if (this.options.rejectCredentials) throw new BrokerAuthError();
    await this.options.auditSink?.record({
      type: 'credentials_validated',
      brokerKind: 'binance',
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
    return buildFixtureAccountSnapshot(this.options.userId);
  }

  async getSymbolInfo(symbol: string): Promise<SymbolInfo> {
    const info = BINANCE_FIXTURE_SYMBOLS[symbol];
    if (!info) throw new BrokerValidationError(`Symbole inconnu: ${symbol}`);
    return info;
  }

  async getMarketSnapshot(symbol: string): Promise<MarketSnapshot> {
    if (!this.connected) throw new BrokerConnectionError();
    return buildFixtureMarketSnapshot(symbol);
  }

  async placeOrder(request: OrderRequest): Promise<OrderResult> {
    if (!this.connected) throw new BrokerConnectionError();
    const info = await this.getSymbolInfo(request.symbol);
    if (request.quantity < info.minQuantity) {
      throw new BrokerPrecisionError(`Quantité sous le minimum exchange (${info.minQuantity})`);
    }
    const ticker = await this.getMarketSnapshot(request.symbol);
    const price = request.price ?? ticker.last;
    if (request.quantity * price < info.minNotional) {
      throw new BrokerPrecisionError(`Valeur d'ordre sous le minimum exchange (${info.minNotional})`);
    }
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
