// Existing metaapi read adapter. Provider authentication is not inferred from mocks.
// Paper order routing is preserved; no real order endpoint is called.
import type { AuditSink } from '../audit.ts';
import { validateCredentials, type MetaApiCredentials } from '../credentials.ts';
import { BrokerConnectionError, BrokerPrecisionError, BrokerValidationError } from '../errors.ts';
import { generateClientOrderId, type IdempotencyStore } from '../idempotency.ts';
import { PaperOrderEngine } from '../paper-engine.ts';
import { createBrokerRateLimiter } from '../rate-limiter.ts';
import { createJsonReader } from '../../data/read-transport.ts';
import { confirmedBody } from '../../data/broker-read.ts';
import { assertMtAccount, parseMtDeals, parseMtPositions, parseMtPrice, parseMtProvisioning,
  type MtAccountRead, type MtDealRead, type MtProvisioningRead } from '../../data/mt-read-contract.ts';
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
  provisioningBaseUrl?: string;
  /** Request timeout — MetaApi REST calls must never hang the lifecycle. */
  timeoutMs?: number;
}

const DEFAULT_BASE_URL = 'https://controlled-bridge.invalid';
const DEFAULT_PROVISIONING_BASE_URL = 'https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai';
const DEFAULT_TIMEOUT_MS = 10_000;

export class MetaApiConnector implements BrokerConnector {
  readonly kind = 'metaapi' as const;
  private readonly credentials: MetaApiCredentials;
  private connected = false;
  private readonly disconnectHandlers: DisconnectHandler[] = [];
  private readonly engine: PaperOrderEngine;
  private readonly fillPlanner: MetaApiFillPlanner;
  private readonly readJSON: ReturnType<typeof createJsonReader>;
  private lifecycle = new AbortController();
  private generation = 0;
  private accountRead = 0;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly provisioningBaseUrl: string;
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
    this.readJSON = createJsonReader(options.fetchImpl);
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.provisioningBaseUrl = options.provisioningBaseUrl ?? DEFAULT_PROVISIONING_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async requestProvisioning(path: string): Promise<unknown> {
    if (!this.options.fetchImpl && !this.options.provisioningBaseUrl) {
      throw new BrokerValidationError('Explicit authorized MetaApi provisioning endpoint required');
    }
    return confirmedBody(await this.readJSON(`${this.provisioningBaseUrl}${path}`, {
      headers: { 'auth-token': this.credentials.token }, signal: this.lifecycle.signal,
      timeoutMs: this.timeoutMs, maxAttempts: 2,
    }));
  }

  private async request(path: string): Promise<unknown> {
    if (!this.options.fetchImpl && !this.options.baseUrl) throw new BrokerValidationError('Explicit authorized MetaApi endpoint required');
    return confirmedBody(await this.readJSON(`${this.baseUrl}${path}`, {
      headers: { 'auth-token': this.credentials.token }, signal: this.lifecycle.signal, timeoutMs: this.timeoutMs, maxAttempts: 2,
    }));
  }

  private async readAccount() {
    const info = await this.request(`/users/current/accounts/${encodeURIComponent(this.credentials.accountId)}/account-information`);
    assertMtAccount(info);
    return info;
  }

  async validateCredentials(): Promise<void> {
    await this.readAccount();
    await this.options.auditSink?.record({
      type: 'credentials_validated',
      brokerKind: 'metaapi',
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
    await this.validateCredentials();
    if (generation !== this.generation) throw new BrokerConnectionError('Connection superseded');
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    ++this.generation;
    this.lifecycle.abort();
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
    const sequence = ++this.accountRead;
    const generation = this.generation;
    const info = await this.readAccount();
    if (!this.connected || generation !== this.generation || sequence !== this.accountRead) throw new BrokerConnectionError('Account read superseded');
    return {
      brokerKind: 'metaapi',
      accountId: this.credentials.accountId,
      balances: [{ currency: info.currency, free: info.freeMargin, used: info.margin, total: info.equity }],
      equity: info.equity,
      timestamp: Date.now(),
    };
  }

  async getAccountDetails(): Promise<MtAccountRead> {
    if (!this.connected) throw new BrokerConnectionError();
    const generation = this.generation;
    const info = await this.readAccount();
    if (!this.connected || generation !== this.generation) throw new BrokerConnectionError('Account read superseded');
    return info;
  }

  async getSymbolInfo(symbol: string): Promise<SymbolInfo> {
    const info = METAAPI_FIXTURE_SYMBOLS[symbol];
    if (!info) throw new BrokerValidationError(`Symbole inconnu: ${symbol}`);
    return info;
  }

  async getMarketSnapshot(symbol: string): Promise<MarketSnapshot> {
    if (!this.connected) throw new BrokerConnectionError();
    const generation = this.generation;
    const encodedSymbol = encodeURIComponent(symbol.replace('/', ''));
    const price = await this.request(`/users/current/accounts/${encodeURIComponent(this.credentials.accountId)}/symbols/${encodedSymbol}/current-price`);
    if (!this.connected || generation !== this.generation) throw new BrokerConnectionError('Market read superseded');
    return parseMtPrice(price, symbol);
  }

  async getLiveSymbolSpecification(symbol: string): Promise<{
    symbol: string; minVolume: number; maxVolume: number; volumeStep: number; contractSize: number;
    profitCurrency: string; allowedOrderTypes: string[];
    tradeMode?: string; priceCalculationMode?: string;
    tickSize?: number; point?: number; stopsLevel?: number; freezeLevel?: number;
  }> {
    if (!this.connected) throw new BrokerConnectionError();
    const generation = this.generation;
    const normalized = symbol.replace('/', '');
    const raw = await this.request(`/users/current/accounts/${encodeURIComponent(this.credentials.accountId)}/symbols/${encodeURIComponent(normalized)}/specification`);
    if (!this.connected || generation !== this.generation) throw new BrokerConnectionError('Specification read superseded');
    if (!raw || typeof raw !== 'object') throw new BrokerValidationError('MetaApi symbol specification unavailable');
    const value = raw as Record<string, unknown>;
    const numbers = ['minVolume', 'maxVolume', 'volumeStep', 'contractSize'] as const;
    for (const name of numbers) if (!Number.isFinite(value[name]) || Number(value[name]) <= 0) {
      throw new BrokerValidationError('MetaApi symbol specification invalid');
    }
    if (Number(value.minVolume) > Number(value.maxVolume) || Number(value.volumeStep) > Number(value.maxVolume) ||
        value.symbol !== normalized || typeof value.profitCurrency !== 'string' || !Array.isArray(value.allowedOrderTypes) ||
        !value.allowedOrderTypes.every(item => typeof item === 'string')) {
      throw new BrokerValidationError('MetaApi symbol specification invalid');
    }
    return { symbol: normalized, minVolume: Number(value.minVolume), maxVolume: Number(value.maxVolume),
      volumeStep: Number(value.volumeStep), contractSize: Number(value.contractSize), profitCurrency: value.profitCurrency,
      allowedOrderTypes: value.allowedOrderTypes as string[],
      ...(typeof value.tradeMode === 'string' ? { tradeMode: value.tradeMode } : {}),
      ...(typeof value.priceCalculationMode === 'string' ? { priceCalculationMode: value.priceCalculationMode } : {}),
      ...(typeof value.tickSize === 'number' ? { tickSize: value.tickSize } : {}),
      ...(typeof value.point === 'number' ? { point: value.point } : {}),
      ...(typeof value.stopsLevel === 'number' ? { stopsLevel: value.stopsLevel } : {}),
      ...(typeof value.freezeLevel === 'number' ? { freezeLevel: value.freezeLevel } : {}),
    };
  }

  async getProvisioningStatus(): Promise<MtProvisioningRead> {
    if (!this.connected) throw new BrokerConnectionError();
    const generation = this.generation;
    const status = parseMtProvisioning(await this.requestProvisioning(
      `/users/current/accounts/${encodeURIComponent(this.credentials.accountId)}`,
    ));
    if (!this.connected || generation !== this.generation) throw new BrokerConnectionError('Status read superseded');
    if (status.id !== this.credentials.accountId) throw new BrokerValidationError('MetaApi account identity mismatch');
    return status;
  }

  /** One provider page. Advance offset by the returned length; stop when length is below limit. */
  async getHistory(startTime: Date, endTime: Date, limit = 100, offset = 0): Promise<MtDealRead[]> {
    if (!this.connected) throw new BrokerConnectionError();
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || !Number.isFinite(startTime.getTime()) ||
        !Number.isFinite(endTime.getTime()) || startTime >= endTime || !Number.isSafeInteger(offset) ||
        offset < 0 || offset > 1_000_000) {
      throw new BrokerValidationError('Invalid history range, limit or offset');
    }
    const generation = this.generation;
    const path = `/users/current/accounts/${encodeURIComponent(this.credentials.accountId)}/history-deals/time/` +
      `${encodeURIComponent(startTime.toISOString())}/${encodeURIComponent(endTime.toISOString())}?offset=${offset}&limit=${limit}`;
    const deals = parseMtDeals(await this.request(path));
    if (!this.connected || generation !== this.generation) throw new BrokerConnectionError('History read superseded');
    if (deals.length > limit || deals.some(deal => deal.timestamp < startTime.getTime() || deal.timestamp > endTime.getTime())) {
      throw new BrokerValidationError('MetaApi history outside requested page or time range');
    }
    return deals;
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
    const generation = this.generation;
    const positions = parseMtPositions(await this.request(
      `/users/current/accounts/${encodeURIComponent(this.credentials.accountId)}/positions`,
    ));
    if (!this.connected || generation !== this.generation) throw new BrokerConnectionError('Positions read superseded');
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
