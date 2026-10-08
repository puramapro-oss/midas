// =============================================================================
// MIDAS — Binance connector: real sandbox-backed adapter
// Market/account data flow through ccxt against Binance's testnet; order
// routing stays paper (paper-engine.ts) — see README.md for why. Never
// imported by the live app: isolated per src/lib/brokers/README.md.
// =============================================================================

import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { getBalance } from '@/lib/exchange/helpers';
import { normalizeQuantity } from '@/lib/trading/execution-safety';
import type { Exchange } from 'ccxt';
import type { AuditSink } from '../audit.ts';
import { validateCredentials, type BinanceCredentials } from '../credentials.ts';
import { BrokerConnectionError, BrokerPrecisionError, BrokerValidationError } from '../errors.ts';
import { generateClientOrderId, type IdempotencyStore } from '../idempotency.ts';
import { PaperOrderEngine } from '../paper-engine.ts';
import { createBrokerRateLimiter } from '../rate-limiter.ts';
import { withRetry, type WithRetryOptions } from '../retry.ts';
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
import { mapCcxtError } from './ccxt-errors.ts';
import type { FillPlanner } from './mock.ts';
import { DEFAULT_FILL_PLANNER } from './mock.ts';

/** Retries on ccxt failures mapped to our typed taxonomy, never on a raw ccxt error. */
function withBinanceRetry<T>(fn: (attempt: number) => Promise<T>, options?: WithRetryOptions): Promise<T> {
  return withRetry(
    (attempt) => fn(attempt).catch((error: unknown) => {
      throw mapCcxtError(error);
    }),
    options,
  );
}

export interface BinanceConnectorOptions {
  userId: string;
  auditSink?: AuditSink;
  idempotencyStore?: IdempotencyStore;
  fillPlanner?: FillPlanner;
}

export class BinanceConnector implements BrokerConnector {
  readonly kind = 'binance' as const;
  private readonly credentials: BinanceCredentials;
  private client: Exchange | null = null;
  private connected = false;
  private readonly disconnectHandlers: DisconnectHandler[] = [];
  private readonly engine: PaperOrderEngine;
  private readonly fillPlanner: FillPlanner;
  private readonly options: BinanceConnectorOptions;

  constructor(rawCredentials: unknown, options: BinanceConnectorOptions) {
    this.options = options;
    this.credentials = validateCredentials('binance', rawCredentials);
    if (!this.credentials.testnet) {
      throw new BrokerValidationError('BinanceConnector: testnet uniquement à ce stade (aucun trade live).');
    }
    this.engine = new PaperOrderEngine('binance', options.userId, {
      auditSink: options.auditSink,
      idempotencyStore: options.idempotencyStore,
      rateLimiter: createBrokerRateLimiter('binance'),
    });
    this.fillPlanner = options.fillPlanner ?? DEFAULT_FILL_PLANNER;
  }

  private ensureClient(): Exchange {
    if (!this.client) {
      this.client = createExchangeClient('binance', {
        apiKey: this.credentials.apiKey,
        secret: this.credentials.secret,
        testnet: true,
      });
    }
    return this.client;
  }

  async validateCredentials(): Promise<void> {
    const client = this.ensureClient();
    // Direct fetchBalance (not the helpers.ts testConnection bool-swallow): we
    // need the real ccxt error mapped+retried, not a flattened true/false that
    // would mislabel a transient network blip as bad credentials.
    await withBinanceRetry(() => client.fetchBalance());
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
    const client = this.ensureClient();
    const balance = await withBinanceRetry(() => getBalance(client));
    const currencies = new Set([...Object.keys(balance.total), ...Object.keys(balance.free), ...Object.keys(balance.used)]);
    return {
      brokerKind: 'binance',
      accountId: this.credentials.apiKey.slice(0, 6),
      balances: [...currencies].map((currency) => ({
        currency,
        free: balance.free[currency] ?? 0,
        used: balance.used[currency] ?? 0,
        total: balance.total[currency] ?? 0,
      })),
      equity: balance.totalUsd,
      timestamp: Date.now(),
    };
  }

  private async loadMarket(symbol: string) {
    const client = this.ensureClient();
    await withBinanceRetry(() => client.loadMarkets());
    const market = client.markets?.[symbol];
    if (!market) throw new BrokerValidationError(`Symbole inconnu: ${symbol}`);
    return { client, market };
  }

  async getSymbolInfo(symbol: string): Promise<SymbolInfo> {
    if (!this.connected) throw new BrokerConnectionError();
    const { market } = await this.loadMarket(symbol);
    return {
      symbol,
      pricePrecision: Number(market.precision?.price ?? 0),
      quantityPrecision: Number(market.precision?.amount ?? 0),
      minQuantity: market.limits?.amount?.min ?? 0,
      maxQuantity: market.limits?.amount?.max ?? null,
      minNotional: market.limits?.cost?.min ?? 0,
      stepSize: Number(market.precision?.amount ?? 0),
    };
  }

  async getMarketSnapshot(symbol: string): Promise<MarketSnapshot> {
    if (!this.connected) throw new BrokerConnectionError();
    const client = this.ensureClient();
    const ticker = await withBinanceRetry(() => client.fetchTicker(symbol));
    const last = Number(ticker.last ?? 0);
    if (!Number.isFinite(last) || last <= 0) throw new BrokerConnectionError('Ticker Binance invalide');
    return {
      symbol,
      bid: Number(ticker.bid ?? last),
      ask: Number(ticker.ask ?? last),
      last,
      timestamp: Date.now(),
    };
  }

  async placeOrder(request: OrderRequest): Promise<OrderResult> {
    if (!this.connected) throw new BrokerConnectionError();
    const { client, market } = await this.loadMarket(request.symbol);
    const ticker = await this.getMarketSnapshot(request.symbol);
    const price = request.price ?? ticker.last;

    let quantity: number;
    try {
      quantity = normalizeQuantity(client, market, request.quantity, price);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Quantité invalide';
      throw new BrokerPrecisionError(message);
    }

    const plan = this.fillPlanner({ ...request, quantity }, price);
    return this.engine.submit({ ...request, quantity }, plan);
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
