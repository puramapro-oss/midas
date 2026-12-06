// =============================================================================
// MIDAS — Binance connector: real sandbox-backed adapter
// Market/account data flow through ccxt against Binance's testnet; order
// routing stays paper (paper-engine.ts) — see README.md for why. Never
// imported by the live app: isolated per src/lib/brokers/README.md.
// =============================================================================

import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import { normalizeQuantity } from '@/lib/trading/execution-safety';
import type { Exchange } from 'ccxt';
import type { AuditSink } from '../audit.ts';
import { validateCredentials, type BinanceCredentials } from '../credentials.ts';
import { BrokerConnectionError, BrokerPrecisionError, BrokerValidationError } from '../errors.ts';
import { generateClientOrderId, type IdempotencyStore } from '../idempotency.ts';
import { PaperOrderEngine } from '../paper-engine.ts';
import { createBrokerRateLimiter } from '../rate-limiter.ts';
import { createSingleFlight } from '../../cache/single-flight.ts';
import { BrokerError } from '../errors.ts';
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

/** CCXT does not expose a reliable per-call abort here. Bound the local read,
 * reject late completion, and never retry an ambiguous or refused response. */
async function withBinanceRetry<T>(fn: () => Promise<T>, signal: AbortSignal, timeoutMs = 10_000): Promise<T> {
  if (signal.aborted) throw new BrokerError('BROKER_CANCELLED', 'Broker read cancelled', false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: () => void = () => {};
  try {
    return await Promise.race([Promise.resolve().then(fn).catch((error: unknown) => { throw mapCcxtError(error); }),
      new Promise<never>((_, reject) => {
        abort = () => reject(new BrokerError('BROKER_CANCELLED', 'Broker read cancelled', false));
        signal.addEventListener('abort', abort, { once: true });
        timer = setTimeout(() => reject(new BrokerError('BROKER_READ_UNKNOWN', 'Broker read timeout; result unknown', false)), timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
}

function validBalance(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const balance = value as Record<string, unknown>;
  return ['free', 'used', 'total'].every(key => {
    const amounts = balance[key];
    return amounts && typeof amounts === 'object' && !Array.isArray(amounts) && Object.values(amounts).every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0);
  });
}

export interface BinanceConnectorOptions {
  userId: string;
  auditSink?: AuditSink;
  idempotencyStore?: IdempotencyStore;
  fillPlanner?: FillPlanner;
  timeoutMs?: number;
}

export class BinanceConnector implements BrokerConnector {
  readonly kind = 'binance' as const;
  private readonly credentials: BinanceCredentials;
  private client: Exchange | null = null;
  private connected = false;
  private readsBlocked = false;
  private lifecycle = new AbortController();
  private generation = 0;
  private readonly coalesce = createSingleFlight();
  private readonly disconnectHandlers: DisconnectHandler[] = [];
  private readonly engine: PaperOrderEngine;
  private readonly fillPlanner: FillPlanner;
  private readonly options: BinanceConnectorOptions;

  constructor(rawCredentials: unknown, options: BinanceConnectorOptions) {
    if (options.timeoutMs !== undefined && (!Number.isFinite(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 30_000)) {
      throw new BrokerValidationError('Invalid read timeout');
    }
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

  private async boundedRead<T>(load: () => Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) throw Object.assign(new BrokerError('BROKER_CANCELLED', 'Broker read cancelled before send', false), { state: 'cancelled', phases: ['cancelled'] });
    if (this.readsBlocked) throw Object.assign(new BrokerError('BROKER_RATE_LIMIT', 'Binance reads paused after provider throttle; Retry-After unavailable', false), { state: 'failed', phases: ['failed'] });
    try { return await withBinanceRetry(load, signal, this.options.timeoutMs); }
    catch (error) {
      if (error instanceof BrokerError) {
        if (error.code === 'BROKER_RATE_LIMIT') this.readsBlocked = true;
        const state = ['BROKER_READ_UNKNOWN', 'BROKER_TIMEOUT', 'BROKER_CONNECTION', 'BROKER_UNKNOWN'].includes(error.code) ? 'unknown' : error.code === 'BROKER_CANCELLED' ? 'cancelled' : 'failed';
        throw Object.assign(new BrokerError(error.code, error.message, false), { state, phases: ['sent', state] });
      }
      throw new BrokerError('BROKER_READ_UNKNOWN', 'Broker read result unknown', false);
    }
  }

  async validateCredentials(): Promise<void> {
    const client = this.ensureClient();
    const signal = this.lifecycle.signal;
    const balance = await this.coalesce(`account:${this.generation}`, () => this.boundedRead(() => client.fetchBalance(), signal));
    if (!validBalance(balance)) throw new BrokerValidationError('Invalid Binance balances');
    await this.options.auditSink?.record({
      type: 'credentials_validated',
      brokerKind: 'binance',
      userId: this.options.userId,
      timestamp: Date.now(),
      details: {},
    });
  }

  async connect(): Promise<void> {
    this.lifecycle.abort();
    this.lifecycle = new AbortController();
    const generation = ++this.generation;
    this.connected = false;
    this.client = null;
    await this.validateCredentials();
    if (generation !== this.generation) throw new BrokerConnectionError('Connection superseded');
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    ++this.generation;
    this.lifecycle.abort();
    this.client = null;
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
    // The shared numeric equity contract lacks a reliable valuation currency.
    // Preserve native balances in CCXT; never value USDT/USDC at USD parity.
    throw new BrokerValidationError('Binance account equity unavailable: verified valuation currency contract required');
  }

  private async loadMarket(symbol: string) {
    const client = this.ensureClient();
    const signal = this.lifecycle.signal; const generation = this.generation;
    await this.coalesce(`markets:${generation}`, () => this.boundedRead(() => client.loadMarkets(), signal));
    if (generation !== this.generation || signal.aborted) throw new BrokerConnectionError('Market read superseded');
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
    const signal = this.lifecycle.signal; const generation = this.generation;
    const ticker = await this.coalesce(`ticker:${generation}:${symbol}`, () => this.boundedRead(() => client.fetchTicker(symbol), signal));
    if (generation !== this.generation || signal.aborted) throw new BrokerConnectionError('Market read superseded');
    const { last, bid, ask, timestamp } = ticker;
    if (ticker.symbol !== symbol || typeof last !== 'number' || typeof bid !== 'number' || typeof ask !== 'number' ||
      ![last, bid, ask].every(n => Number.isFinite(n) && n > 0) || bid > ask || typeof timestamp !== 'number' ||
      !Number.isSafeInteger(timestamp) || timestamp < Date.now() - 120_000 || timestamp > Date.now() + 5000) {
      throw new BrokerValidationError('Invalid, mismatched or stale Binance ticker');
    }
    return { symbol, bid, ask, last, timestamp };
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
