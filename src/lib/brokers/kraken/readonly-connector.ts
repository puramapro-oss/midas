import { CircuitBreaker } from '../../circuit-breaker.ts';
import { createExchangeClient } from '../../exchange/ccxt-client.ts';
import {
  BrokerAuthError,
  BrokerConnectionError,
  BrokerError,
  BrokerRateLimitError,
  BrokerTimeoutError,
  BrokerValidationError,
} from '../errors.ts';
import { TokenBucket } from '../rate-limiter.ts';
import { withRetry } from '../retry.ts';
import type {
  KrakenAssetPosition,
  KrakenNormalizedOrder,
  KrakenNormalizedTrade,
  KrakenOrder,
  KrakenPageRequest,
  KrakenReadonlyAuditEvent,
  KrakenReadonlyClient,
  KrakenReadonlyConnectorOptions,
  KrakenReadonlyPage,
  KrakenSymbolPrecision,
  KrakenTrade,
} from './readonly-types.ts';

export type {
  KrakenAssetPosition,
  KrakenNormalizedOrder,
  KrakenNormalizedTrade,
  KrakenPageRequest,
  KrakenReadonlyAuditEvent,
  KrakenReadonlyClient,
  KrakenReadonlyConnectorOptions,
  KrakenReadonlyPage,
  KrakenSymbolPrecision,
} from './readonly-types.ts';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const KRAKEN_READ_RATE = { capacity: 15, refillPerMs: 1 / 1_000 };

/**
 * Private Kraken reader. It deliberately exposes no order, funding or withdrawal method.
 * A timed-out call invalidates the connection; callers must reconnect explicitly so an
 * unresolved provider request is never overlapped by a blind retry.
 */
export class KrakenReadonlyConnector {
  private readonly credentials: { apiKey: string; secret: string };
  private client: KrakenReadonlyClient | null = null;
  private generation = 0;
  private breaker = new CircuitBreaker('kraken-readonly', { failureThreshold: 3, resetTimeoutMs: 30_000 });
  private readonly limiter: TokenBucket;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly clockSkewMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly audit: (event: KrakenReadonlyAuditEvent) => void;
  private readonly clientFactory: NonNullable<KrakenReadonlyConnectorOptions['clientFactory']>;

  constructor(
    credentials: { apiKey: string; secret: string },
    options: KrakenReadonlyConnectorOptions = {},
  ) {
    if (!credentials.apiKey.trim() || !credentials.secret.trim()) {
      throw new BrokerValidationError('Kraken credentials are required');
    }
    this.credentials = credentials;
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.maxAttempts = options.maxAttempts ?? 3;
    this.clockSkewMs = options.clockSkewMs ?? 60_000;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.audit = options.audit ?? (() => undefined);
    this.clientFactory = options.clientFactory ?? ((value) => createExchangeClient('kraken', value) as KrakenReadonlyClient);
    this.limiter = new TokenBucket(KRAKEN_READ_RATE, this.now());
  }

  async connect(): Promise<void> {
    const disconnecting = this.disconnect();
    const generation = this.generation;
    await disconnecting;
    this.assertGeneration(generation);
    const client = this.clientFactory({ ...this.credentials, testnet: false });
    try {
      await this.withTimeout(client.loadMarkets());
      this.assertGeneration(generation);
      this.client = client;
      this.breaker = new CircuitBreaker('kraken-readonly', { failureThreshold: 3, resetTimeoutMs: 30_000 });
      this.record('connect', 'success');
    } catch (error) {
      if (generation === this.generation && this.client === client) {
        this.generation += 1;
        this.client = null;
      }
      await this.closeClient(client);
      const safeError = this.mapProviderError(error);
      this.record('connect', 'failure', safeError.code);
      throw safeError;
    }
  }

  async reconnect(): Promise<void> {
    await this.connect();
  }

  async disconnect(): Promise<void> {
    const client = this.client;
    this.generation += 1;
    this.client = null;
    if (client) await this.closeClient(client);
  }

  async syncPositions(): Promise<{ rows: KrakenAssetPosition[]; observedAt: string; freshness: 'provider' | 'observed' }> {
    return this.read('positions', (client) => client.fetchBalance(), (balance) => {
      const observedAt = this.now();
      if (!balance.total || typeof balance.total !== 'object' || Array.isArray(balance.total)
        || !Object.values(balance.total).every(Number.isFinite)) {
        throw new BrokerConnectionError('Kraken returned an invalid balance shape');
      }
      this.assertTimestamp(balance.timestamp, observedAt, 'balance');
      const rows = Object.entries(balance.total)
        .filter((entry): entry is [string, number] => Number.isFinite(entry[1]) && entry[1] !== 0)
        .map(([asset, total]) => ({ asset, total }))
        .sort((a, b) => a.asset.localeCompare(b.asset));
      return { rows, observedAt: new Date(observedAt).toISOString(),
        freshness: balance.timestamp ? 'provider' as const : 'observed' as const };
    });
  }

  async syncOrders(kind: 'open' | 'closed', request: KrakenPageRequest = {}): Promise<KrakenReadonlyPage<KrakenNormalizedOrder>> {
    const page = this.pageRequest(request);
    return this.read(`${kind}_orders`, (client) => kind === 'open'
      ? client.fetchOpenOrders(page.symbol, page.since, page.limit, { ofs: page.offset })
      : client.fetchClosedOrders(page.symbol, page.since, page.limit, { ofs: page.offset }), (raw) => {
      const observedAt = this.now();
      if (!Array.isArray(raw) || raw.length > page.limit) throw new BrokerConnectionError('Kraken returned an invalid order page');
      const rows = raw.map((order) => this.normalizeOrder(order, observedAt));
      return this.page(rows, page.offset, page.limit, observedAt);
    });
  }

  async syncHistory(request: KrakenPageRequest = {}): Promise<KrakenReadonlyPage<KrakenNormalizedTrade>> {
    const page = this.pageRequest(request);
    return this.read('trade_history', (client) =>
      client.fetchMyTrades(page.symbol, page.since, page.limit, { ofs: page.offset }), (raw) => {
      const observedAt = this.now();
      if (!Array.isArray(raw) || raw.length > page.limit) throw new BrokerConnectionError('Kraken returned an invalid trade page');
      const rows = raw.map((trade) => this.normalizeTrade(trade, observedAt));
      return this.page(rows, page.offset, page.limit, observedAt);
    });
  }

  getSymbolPrecision(symbol: string): KrakenSymbolPrecision {
    const client = this.requireClient();
    const market = client.market(symbol);
    const amount = market?.precision?.amount;
    const price = market?.precision?.price;
    if (market?.active === false || !Number.isFinite(amount) || !Number.isFinite(price)) {
      throw new BrokerValidationError('Kraken symbol precision is unavailable');
    }
    return {
      symbol: market.symbol ?? symbol,
      amount: amount as number,
      price: price as number,
      minimumAmount: Number.isFinite(market.limits?.amount?.min) ? market.limits?.amount?.min as number : null,
      minimumCost: Number.isFinite(market.limits?.cost?.min) ? market.limits?.cost?.min as number : null,
    };
  }

  private async read<T, R>(operation: string, callback: (client: KrakenReadonlyClient) => Promise<T>, normalize: (value: T) => R): Promise<R> {
    const client = this.requireClient();
    const generation = this.generation;
    const breaker = this.breaker;
    try {
      const result = await breaker.execute(() => withRetry(async () => {
        this.assertGeneration(generation);
        await this.consumeRateLimit();
        this.assertGeneration(generation);
        try {
          const value = await this.withTimeout(callback(client));
          this.assertGeneration(generation);
          return value;
        } catch (error) {
          throw this.mapProviderError(error);
        }
      }, {
        policy: { maxAttempts: this.maxAttempts, baseDelayMs: 250, maxDelayMs: 2_000,
          isRetryable: (error) => generation === this.generation && error instanceof BrokerError
            && error.retryable && !(error instanceof BrokerTimeoutError) },
        sleep: this.sleep,
      }));
      this.assertGeneration(generation);
      const normalized = normalize(result);
      this.assertGeneration(generation);
      this.record(operation, 'success');
      return normalized;
    } catch (error) {
      const safeError = this.mapProviderError(error);
      if (safeError instanceof BrokerTimeoutError && generation === this.generation && this.client === client) {
        this.generation += 1;
        this.client = null;
        void this.closeClient(client);
      }
      this.record(operation, 'failure', safeError.code);
      throw safeError;
    }
  }

  private assertGeneration(generation: number): void {
    if (generation !== this.generation) throw new BrokerConnectionError('Kraken connection changed during the request');
  }

  private async closeClient(client: KrakenReadonlyClient): Promise<void> {
    try { await this.withTimeout(client.close()); } catch { /* Provider cleanup must remain bounded. */ }
  }

  private async consumeRateLimit(): Promise<void> {
    try {
      this.limiter.consume(1, this.now());
    } catch (error) {
      if (!(error instanceof BrokerRateLimitError)) throw error;
      await this.sleep(error.retryAfterMs);
      this.limiter.consume(1, this.now());
    }
  }

  private async withTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new BrokerTimeoutError()), this.timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private requireClient(): KrakenReadonlyClient {
    if (!this.client) throw new BrokerConnectionError('Kraken reader is not connected');
    return this.client;
  }

  private pageRequest(request: KrakenPageRequest): Required<Pick<KrakenPageRequest, 'limit' | 'offset'>> & KrakenPageRequest {
    const limit = request.limit ?? DEFAULT_PAGE_SIZE;
    const offset = request.offset ?? 0;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) throw new BrokerValidationError('Kraken page limit is invalid');
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) throw new BrokerValidationError('Kraken page offset is invalid');
    if (request.since !== undefined && (!Number.isSafeInteger(request.since) || request.since < 0)) {
      throw new BrokerValidationError('Kraken history start is invalid');
    }
    return { ...request, limit, offset };
  }

  private page<T>(rows: T[], offset: number, limit: number, observedAt: number): KrakenReadonlyPage<T> {
    const complete = rows.length < limit;
    return { rows, observedAt: new Date(observedAt).toISOString(), offset,
      nextOffset: complete ? null : offset + rows.length, complete };
  }

  private normalizeOrder(order: KrakenOrder, observedAt: number): KrakenNormalizedOrder {
    if (!order.id || !order.symbol || !order.status || !order.side || !order.type
      || !Number.isFinite(order.amount) || (order.amount as number) <= 0
      || !Number.isFinite(order.filled) || (order.filled as number) < 0
      || (order.filled as number) > (order.amount as number)
      || (order.price != null && (!Number.isFinite(order.price) || order.price <= 0))) {
      throw new BrokerConnectionError('Kraken returned an invalid order');
    }
    this.assertTimestamp(order.timestamp, observedAt, 'order');
    return { id: order.id, clientOrderId: order.clientOrderId ?? null, symbol: order.symbol,
      timestamp: order.timestamp ?? null, status: order.status, side: order.side, type: order.type,
      amount: order.amount as number, filled: order.filled as number,
      price: Number.isFinite(order.price) ? order.price as number : null };
  }

  private normalizeTrade(trade: KrakenTrade, observedAt: number): KrakenNormalizedTrade {
    if (!trade.id || !trade.symbol || !trade.side || !Number.isFinite(trade.timestamp)
      || !Number.isFinite(trade.amount) || (trade.amount as number) <= 0
      || !Number.isFinite(trade.price) || (trade.price as number) <= 0
      || !Number.isFinite(trade.cost) || (trade.cost as number) < 0) {
      throw new BrokerConnectionError('Kraken returned an invalid trade');
    }
    this.assertTimestamp(trade.timestamp, observedAt, 'trade');
    const fee = trade.fee && Number.isFinite(trade.fee.cost) && trade.fee.currency
      ? { cost: trade.fee.cost as number, currency: trade.fee.currency } : null;
    return { id: trade.id, orderId: trade.order ?? null, symbol: trade.symbol, timestamp: trade.timestamp as number,
      side: trade.side, amount: trade.amount as number, price: trade.price as number, cost: trade.cost as number, fee };
  }

  private assertTimestamp(timestamp: number | undefined, observedAt: number, kind: string): void {
    if (timestamp !== undefined && (!Number.isSafeInteger(timestamp) || timestamp < 0
      || timestamp > observedAt + this.clockSkewMs)) {
      throw new BrokerConnectionError(`Kraken returned an invalid ${kind} timestamp`);
    }
  }

  private mapProviderError(error: unknown): BrokerError {
    if (error instanceof BrokerError) return error;
    const name = error instanceof Error ? error.name : '';
    if (name === 'AuthenticationError' || name === 'PermissionDenied') return new BrokerAuthError();
    if (name === 'RateLimitExceeded' || name === 'DDoSProtection') return new BrokerRateLimitError(1_000);
    if (name === 'RequestTimeout') return new BrokerTimeoutError();
    if (name === 'NetworkError' || name === 'ExchangeNotAvailable') return new BrokerConnectionError();
    return new BrokerError('BROKER_PROVIDER_REJECTED', 'Kraken provider rejected the read request', false);
  }

  private record(operation: string, outcome: 'success' | 'failure', code?: string): void {
    this.audit({ operation, outcome, ...(code ? { code } : {}), observedAt: new Date(this.now()).toISOString() });
  }
}
