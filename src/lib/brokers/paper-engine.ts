// =============================================================================
// MIDAS — Broker connectors: shared paper order lifecycle engine
// Every connector in this module (Binance/MetaApi/FundedNext, real or mock)
// delegates order placement/tracking/cancellation to this engine. No code
// path in src/lib/brokers/** ever calls a broker's real order endpoint —
// mirrors the existing, gate-enforced posture of
// src/lib/trading/paper-trading-engine.ts (D2=A). Market/account data can be
// real (sandbox/testnet) once credentials arrive; order routing stays paper
// until a dedicated, explicit decision lifts that — not part of this module.
// =============================================================================

import type { AuditSink } from './audit.ts';
import { DuplicateOrderError, BrokerValidationError } from './errors.ts';
import { InMemoryIdempotencyStore, type IdempotencyStore } from './idempotency.ts';
import { TokenBucket } from './rate-limiter.ts';
import type { BrokerKind, Fill, OrderRequest, OrderResult, OrderStatus, OrderSide } from './types.ts';

/** Net exposure for one symbol, derived from every order's realized fills (any status). */
export interface AggregatedPosition {
  symbol: string;
  side: OrderSide;
  quantity: number;
  entryPrice: number;
}

export interface FillPlanStep {
  quantity: number;
  price: number;
  feeRate?: number;
}

export type FillPlan = FillPlanStep[] | 'reject';

export interface PaperEngineDeps {
  idempotencyStore?: IdempotencyStore;
  auditSink?: AuditSink;
  rateLimiter?: TokenBucket;
}

function baseResult(request: OrderRequest, status: OrderStatus): OrderResult {
  return {
    clientOrderId: request.clientOrderId,
    brokerOrderId: null,
    symbol: request.symbol,
    side: request.side,
    type: request.type,
    status,
    requestedQuantity: request.quantity,
    filledQuantity: 0,
    remainingQuantity: request.quantity,
    averagePrice: null,
    fills: [],
    fees: 0,
    isPaper: true,
    updatedAt: Date.now(),
  };
}

function applyFill(order: OrderResult, step: FillPlanStep): OrderResult {
  const fee = step.quantity * step.price * (step.feeRate ?? 0.001);
  const fill: Fill = { price: step.price, quantity: step.quantity, fee, feeCurrency: 'USDT', timestamp: Date.now() };
  const fills = [...order.fills, fill];
  const filledQuantity = order.filledQuantity + step.quantity;
  const remainingQuantity = Math.max(0, order.requestedQuantity - filledQuantity);
  const notional = fills.reduce((sum, f) => sum + f.price * f.quantity, 0);
  const averagePrice = filledQuantity > 0 ? notional / filledQuantity : null;
  const status: OrderStatus = remainingQuantity <= 1e-9 ? 'filled' : 'partially_filled';

  return {
    ...order,
    brokerOrderId: order.brokerOrderId ?? `PAPER-${order.clientOrderId}`,
    fills,
    filledQuantity,
    remainingQuantity,
    averagePrice,
    fees: order.fees + fee,
    status,
    updatedAt: Date.now(),
  };
}

export class PaperOrderEngine {
  private readonly orders = new Map<string, OrderResult>();
  private readonly idempotency: IdempotencyStore;
  private readonly brokerKind: BrokerKind;
  private readonly userId: string;
  private readonly deps: PaperEngineDeps;

  constructor(brokerKind: BrokerKind, userId: string, deps: PaperEngineDeps = {}) {
    this.brokerKind = brokerKind;
    this.userId = userId;
    this.deps = deps;
    this.idempotency = deps.idempotencyStore ?? new InMemoryIdempotencyStore();
  }

  private async audit(type: Parameters<AuditSink['record']>[0]['type'], clientOrderId: string, details: Record<string, unknown>): Promise<void> {
    await this.deps.auditSink?.record({
      type,
      brokerKind: this.brokerKind,
      userId: this.userId,
      clientOrderId,
      timestamp: Date.now(),
      details,
    });
  }

  async submit(request: OrderRequest, plan: FillPlan): Promise<OrderResult> {
    const isNew = await this.idempotency.reserve(request.clientOrderId);
    if (!isNew) {
      const existing = this.orders.get(request.clientOrderId);
      await this.audit('duplicate_order_blocked', request.clientOrderId, {});
      if (existing) return existing;
      throw new DuplicateOrderError(request.clientOrderId);
    }

    this.deps.rateLimiter?.consume(1);

    if (plan === 'reject') {
      const rejected = baseResult(request, 'rejected');
      this.orders.set(request.clientOrderId, rejected);
      await this.audit('order_rejected', request.clientOrderId, {});
      return rejected;
    }

    let order = baseResult(request, 'submitted');
    this.orders.set(request.clientOrderId, order);
    await this.audit('order_submitted', request.clientOrderId, { quantity: request.quantity, symbol: request.symbol });

    for (const step of plan) {
      order = applyFill(order, step);
      this.orders.set(request.clientOrderId, order);
      await this.audit('fill_received', request.clientOrderId, { ...step });
    }

    await this.idempotency.record(request.clientOrderId, order.brokerOrderId ?? '');
    return order;
  }

  async get(clientOrderId: string): Promise<OrderResult> {
    const order = this.orders.get(clientOrderId);
    if (!order) throw new BrokerValidationError(`Ordre inconnu: ${clientOrderId}`);
    return order;
  }

  async cancel(clientOrderId: string): Promise<OrderResult> {
    const order = await this.get(clientOrderId);
    if (order.status === 'filled' || order.status === 'canceled' || order.status === 'rejected') {
      return order;
    }
    const canceled: OrderResult = { ...order, status: 'canceled', remainingQuantity: 0, updatedAt: Date.now() };
    this.orders.set(clientOrderId, canceled);
    await this.audit('order_canceled', clientOrderId, { filledQuantity: order.filledQuantity });
    return canceled;
  }

  listOpenSymbols(): string[] {
    return [...this.orders.values()]
      .filter((order) => order.status === 'submitted' || order.status === 'partially_filled')
      .map((order) => order.symbol);
  }

  /**
   * Net exposure per symbol from every realized fill, regardless of the
   * owning order's final status (a canceled order that partially filled
   * before cancellation still left real exposure behind).
   */
  getOpenPositions(): AggregatedPosition[] {
    const bySymbol = new Map<string, { net: number; cost: number }>();
    for (const order of this.orders.values()) {
      if (order.filledQuantity <= 0 || order.averagePrice === null) continue;
      const sign = order.side === 'buy' ? 1 : -1;
      const entry = bySymbol.get(order.symbol) ?? { net: 0, cost: 0 };
      entry.net += sign * order.filledQuantity;
      entry.cost += sign * order.filledQuantity * order.averagePrice;
      bySymbol.set(order.symbol, entry);
    }

    const positions: AggregatedPosition[] = [];
    for (const [symbol, { net, cost }] of bySymbol) {
      if (Math.abs(net) <= 1e-9) continue;
      positions.push({
        symbol,
        side: net > 0 ? 'buy' : 'sell',
        quantity: Math.abs(net),
        entryPrice: cost / net,
      });
    }
    return positions;
  }

  getOpenPosition(symbol: string): AggregatedPosition | null {
    return this.getOpenPositions().find((position) => position.symbol === symbol) ?? null;
  }
}
