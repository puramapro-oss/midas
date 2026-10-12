// Existing fundednext read adapter. Provider authentication is not inferred from mocks.
// Paper order routing is preserved; no real order endpoint is called.
import type { AuditSink } from '../audit.ts';
import { validateCredentials, type FundedNextCredentials } from '../credentials.ts';
import { BrokerConnectionError, BrokerPrecisionError, BrokerValidationError } from '../errors.ts';
import { generateClientOrderId, type IdempotencyStore } from '../idempotency.ts';
import { PaperOrderEngine } from '../paper-engine.ts';
import { createBrokerRateLimiter } from '../rate-limiter.ts';
import { createJsonReader } from '../../data/read-transport.ts';
import { confirmedBody } from '../../data/broker-read.ts';
import { assertMtAccount, parseMtPrice } from '../../data/mt-read-contract.ts';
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
import { FUNDEDNEXT_FIXTURE_SYMBOLS } from './fixtures.ts';
import { DEFAULT_FUNDEDNEXT_FILL_PLANNER, type FundedNextFillPlanner } from './mock.ts';
import { assertPreTrade, type AccountRiskState } from './rules.ts';

export type FetchImpl = typeof fetch;

export interface FundedNextConnectorOptions {
  userId: string;
  auditSink?: AuditSink;
  idempotencyStore?: IdempotencyStore;
  fillPlanner?: FundedNextFillPlanner;
  fetchImpl?: FetchImpl;
  baseUrl?: string;
  timeoutMs?: number;
}

const DEFAULT_BASE_URL = 'https://controlled-bridge.invalid';
const DEFAULT_TIMEOUT_MS = 10_000;

export class FundedNextConnector implements BrokerConnector {
  readonly kind = 'fundednext' as const;
  private readonly credentials: FundedNextCredentials;
  private connected = false;
  private readonly disconnectHandlers: DisconnectHandler[] = [];
  private readonly engine: PaperOrderEngine;
  private readonly fillPlanner: FundedNextFillPlanner;
  private readonly readJSON: ReturnType<typeof createJsonReader>;
  private lifecycle = new AbortController();
  private generation = 0;
  private accountRead = 0;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  /** accountId provisioning (login+password+server → MetaApi accountId) happens in the final phase. */
  private readonly provisionalAccountId: string;
  private riskState: AccountRiskState | null = null;
  private readonly options: FundedNextConnectorOptions;

  constructor(rawCredentials: unknown, options: FundedNextConnectorOptions) {
    this.options = options;
    this.credentials = validateCredentials('fundednext', rawCredentials);
    this.provisionalAccountId = `${this.credentials.server}:${this.credentials.login}`;
    this.engine = new PaperOrderEngine('fundednext', options.userId, {
      auditSink: options.auditSink,
      idempotencyStore: options.idempotencyStore,
      rateLimiter: createBrokerRateLimiter('fundednext'),
    });
    this.fillPlanner = options.fillPlanner ?? DEFAULT_FUNDEDNEXT_FILL_PLANNER;
    this.readJSON = createJsonReader(options.fetchImpl);
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async request(path: string): Promise<unknown> {
    if (!this.options.fetchImpl) throw new BrokerValidationError('FundedNext bridge provisioning and authenticated account mapping unavailable');
    return confirmedBody(await this.readJSON(`${this.baseUrl}${path}`, {
      headers: { 'mt-login': this.credentials.login, 'mt-server': this.credentials.server }, signal: this.lifecycle.signal, timeoutMs: this.timeoutMs, maxAttempts: 2,
    }));
  }

  private async readAccount() {
    const info = await this.request(`/users/current/accounts/${encodeURIComponent(this.provisionalAccountId)}/account-information`);
    assertMtAccount(info);
    return info;
  }

  async validateCredentials(): Promise<void> {
    await this.readAccount();
    await this.options.auditSink?.record({
      type: 'credentials_validated',
      brokerKind: 'fundednext',
      userId: this.options.userId,
      timestamp: Date.now(),
      details: { programPhase: this.credentials.programPhase },
    });
  }

  async connect(): Promise<void> {
    this.lifecycle.abort();
    this.lifecycle = new AbortController();
    const generation = ++this.generation;
    this.connected = false;
    const info = await this.readAccount();
    if (generation !== this.generation) throw new BrokerConnectionError('Connection superseded');
    this.riskState = {
      startOfDayEquity: info.equity,
      initialBalance: info.balance,
      currentEquity: info.equity,
      tradingDaysCompleted: 0,
    };
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    ++this.generation;
    this.lifecycle.abort();
    this.connected = false;
    this.riskState = null;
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
    if (this.riskState) this.riskState.currentEquity = info.equity;
    return {
      brokerKind: 'fundednext',
      accountId: this.provisionalAccountId,
      balances: [{ currency: info.currency, free: info.freeMargin, used: info.margin, total: info.equity }],
      equity: info.equity,
      timestamp: Date.now(),
    };
  }

  async getSymbolInfo(symbol: string): Promise<SymbolInfo> {
    const info = FUNDEDNEXT_FIXTURE_SYMBOLS[symbol];
    if (!info) throw new BrokerValidationError(`Symbole inconnu: ${symbol}`);
    return info;
  }

  async getMarketSnapshot(symbol: string): Promise<MarketSnapshot> {
    if (!this.connected) throw new BrokerConnectionError();
    const generation = this.generation;
    const encodedSymbol = encodeURIComponent(symbol.replace('/', ''));
    const price = await this.request(`/users/current/accounts/${encodeURIComponent(this.provisionalAccountId)}/symbols/${encodedSymbol}/current-price`);
    if (!this.connected || generation !== this.generation) throw new BrokerConnectionError('Market read superseded');
    return parseMtPrice(price, symbol);
  }

  async placeOrder(request: OrderRequest): Promise<OrderResult> {
    if (!this.connected || !this.riskState) throw new BrokerConnectionError();
    assertPreTrade(this.credentials.programPhase, this.riskState);

    const info = await this.getSymbolInfo(request.symbol);
    if (request.quantity < info.minQuantity) {
      throw new BrokerPrecisionError(`Volume sous le minimum programme (${info.minQuantity})`);
    }
    const ticker = await this.getMarketSnapshot(request.symbol);
    const price = request.price ?? ticker.last;
    const plan = this.fillPlanner(request, price);
    const result = await this.engine.submit(request, plan);
    this.riskState.currentEquity -= result.fees;
    return result;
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
