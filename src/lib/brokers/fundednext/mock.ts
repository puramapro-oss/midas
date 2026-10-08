// =============================================================================
// MIDAS — FundedNext connector: offline mock (fixtures only, no network)
// Composes the paper order engine with PropFirmRulesEngine: every placeOrder
// call is gated by the program's daily-loss/drawdown rules before it ever
// reaches the (paper) engine.
// =============================================================================

import type { AuditSink } from '../audit.ts';
import { validateCredentials, type FundedNextCredentials } from '../credentials.ts';
import { BrokerAuthError, BrokerConnectionError, BrokerPrecisionError, BrokerValidationError } from '../errors.ts';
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
import { buildFixtureAccountSnapshot, buildFixtureMarketSnapshot, FUNDEDNEXT_FIXTURE_SYMBOLS } from './fixtures.ts';
import { assertPreTrade, type AccountRiskState } from './rules.ts';

export type FundedNextFillPlanner = (request: OrderRequest, price: number) => FillPlan;

export const DEFAULT_FUNDEDNEXT_FILL_PLANNER: FundedNextFillPlanner = (request, price) => [{ quantity: request.quantity, price }];

export interface MockFundedNextConnectorOptions {
  userId: string;
  auditSink?: AuditSink;
  idempotencyStore?: IdempotencyStore;
  fillPlanner?: FundedNextFillPlanner;
  rejectCredentials?: boolean;
  initialBalance?: number;
}

export class MockFundedNextConnector implements BrokerConnector {
  readonly kind = 'fundednext' as const;
  private connected = false;
  private readonly disconnectHandlers: DisconnectHandler[] = [];
  private readonly engine: PaperOrderEngine;
  private readonly fillPlanner: FundedNextFillPlanner;
  private readonly credentials: FundedNextCredentials;
  private readonly riskState: AccountRiskState;
  private readonly options: MockFundedNextConnectorOptions;

  constructor(rawCredentials: unknown, options: MockFundedNextConnectorOptions) {
    this.options = options;
    this.credentials = validateCredentials('fundednext', rawCredentials);
    const initialBalance = options.initialBalance ?? 100_000;
    this.riskState = {
      startOfDayEquity: initialBalance,
      initialBalance,
      currentEquity: initialBalance,
      tradingDaysCompleted: 0,
    };
    this.engine = new PaperOrderEngine('fundednext', options.userId, {
      auditSink: options.auditSink,
      idempotencyStore: options.idempotencyStore,
      rateLimiter: createBrokerRateLimiter('fundednext'),
    });
    this.fillPlanner = options.fillPlanner ?? DEFAULT_FUNDEDNEXT_FILL_PLANNER;
  }

  async validateCredentials(): Promise<void> {
    if (this.options.rejectCredentials) throw new BrokerAuthError();
    await this.options.auditSink?.record({
      type: 'credentials_validated',
      brokerKind: 'fundednext',
      userId: this.options.userId,
      timestamp: Date.now(),
      details: { programPhase: this.credentials.programPhase },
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
    return { ...buildFixtureAccountSnapshot(this.options.userId, this.riskState.initialBalance), equity: this.riskState.currentEquity };
  }

  async getSymbolInfo(symbol: string): Promise<SymbolInfo> {
    const info = FUNDEDNEXT_FIXTURE_SYMBOLS[symbol];
    if (!info) throw new BrokerValidationError(`Symbole inconnu: ${symbol}`);
    return info;
  }

  async getMarketSnapshot(symbol: string): Promise<MarketSnapshot> {
    if (!this.connected) throw new BrokerConnectionError();
    return buildFixtureMarketSnapshot(symbol);
  }

  async placeOrder(request: OrderRequest): Promise<OrderResult> {
    if (!this.connected) throw new BrokerConnectionError();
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

  /** Test-only hook: forces a risk-state breach without needing hundreds of fills. */
  setRiskStateForTest(partial: Partial<AccountRiskState>): void {
    Object.assign(this.riskState, partial);
  }
}
