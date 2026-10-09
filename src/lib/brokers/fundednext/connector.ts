// =============================================================================
// MIDAS — FundedNext connector: real sandbox-backed adapter
// FundedNext accounts are MT4/MT5 accounts hosted on FundedNext's servers —
// this adapter talks to them through a MetaApi-compatible REST bridge (same
// shape as metaapi/connector.ts), gated by PropFirmRulesEngine on every
// order. fetchImpl is injectable (never touches the network in tests).
// Order routing stays paper (paper-engine.ts) — see README.md.
// =============================================================================

import type { AuditSink } from '../audit.ts';
import { validateCredentials, type FundedNextCredentials } from '../credentials.ts';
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

interface MtAccountInformation {
  balance: number;
  equity: number;
  currency: string;
}

interface MtPrice {
  bid: number;
  ask: number;
}

const DEFAULT_BASE_URL = 'https://mt-client-api-v1.sandbox.agiliumtrade.ai';
const DEFAULT_TIMEOUT_MS = 10_000;

export class FundedNextConnector implements BrokerConnector {
  readonly kind = 'fundednext' as const;
  private readonly credentials: FundedNextCredentials;
  private connected = false;
  private readonly disconnectHandlers: DisconnectHandler[] = [];
  private readonly engine: PaperOrderEngine;
  private readonly fillPlanner: FundedNextFillPlanner;
  private readonly fetchImpl: FetchImpl;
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
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async request<T>(path: string): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        headers: { 'mt-login': this.credentials.login, 'mt-server': this.credentials.server },
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) throw new BrokerAuthError();
      if (!response.ok) throw new BrokerConnectionError(`FundedNext HTTP ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof BrokerAuthError || error instanceof BrokerConnectionError) throw error;
      if (error instanceof Error && error.name === 'AbortError') throw new BrokerTimeoutError();
      throw new BrokerConnectionError(error instanceof Error ? error.message : 'FundedNext unreachable');
    } finally {
      clearTimeout(timeout);
    }
  }

  async validateCredentials(): Promise<void> {
    await withRetry(() => this.request<MtAccountInformation>(`/users/current/accounts/${this.provisionalAccountId}/account-information`));
    await this.options.auditSink?.record({
      type: 'credentials_validated',
      brokerKind: 'fundednext',
      userId: this.options.userId,
      timestamp: Date.now(),
      details: { programPhase: this.credentials.programPhase },
    });
  }

  async connect(): Promise<void> {
    const info = await withRetry(() => this.request<MtAccountInformation>(`/users/current/accounts/${this.provisionalAccountId}/account-information`));
    this.riskState = {
      startOfDayEquity: info.equity,
      initialBalance: info.balance,
      currentEquity: info.equity,
      tradingDaysCompleted: 0,
    };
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
    const info = await withRetry(() => this.request<MtAccountInformation>(`/users/current/accounts/${this.provisionalAccountId}/account-information`));
    if (this.riskState) this.riskState.currentEquity = info.equity;
    return {
      brokerKind: 'fundednext',
      accountId: this.provisionalAccountId,
      balances: [{ currency: info.currency, free: info.balance, used: info.equity - info.balance, total: info.equity }],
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
    const encodedSymbol = encodeURIComponent(symbol.replace('/', ''));
    const price = await withRetry(() =>
      this.request<MtPrice>(`/users/current/accounts/${this.provisionalAccountId}/symbols/${encodedSymbol}/current-price`),
    );
    return { symbol, bid: price.bid, ask: price.ask, last: (price.bid + price.ask) / 2, timestamp: Date.now() };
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
