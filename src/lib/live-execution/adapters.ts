import type { LiveExecutionAdapter, LiveExecutionIntent, LiveExecutionRecord, ProviderReceipt } from './types';

export interface KrakenTradeTransport {
  createOrder(symbol: string, type: string, side: string, amount: number, price?: number,
    params?: Record<string, unknown>): Promise<unknown>;
  fetchOrder(id: string, symbol: string): Promise<unknown>;
  cancelOrder(id: string, symbol: string): Promise<unknown>;
}

type RawOrder = { id?: unknown; clientOrderId?: unknown; status?: unknown; filled?: unknown; average?: unknown;
  price?: unknown; fee?: { cost?: unknown }; timestamp?: unknown };

function krakenReceipt(raw: unknown, fallbackClientId: string): ProviderReceipt {
  const order = raw as RawOrder;
  const statusMap: Record<string, ProviderReceipt['status']> = { open: 'open', closed: 'filled', canceled: 'canceled',
    cancelled: 'canceled', rejected: 'rejected', expired: 'canceled' };
  const filledQuantity = typeof order?.filled === 'number' ? order.filled : undefined;
  const mappedStatus = statusMap[String(order?.status)] ?? 'unknown';
  return { providerOrderId: typeof order?.id === 'string' ? order.id : undefined,
    clientOrderId: typeof order?.clientOrderId === 'string' ? order.clientOrderId : fallbackClientId,
    status: mappedStatus === 'open' && (filledQuantity ?? 0) > 0 ? 'partially_filled' : mappedStatus,
    filledQuantity,
    averagePrice: typeof order?.average === 'number' ? order.average : typeof order?.price === 'number' ? order.price : undefined,
    fees: typeof order?.fee?.cost === 'number' ? order.fee.cost : undefined,
    observedAt: typeof order?.timestamp === 'number' ? order.timestamp : Date.now() };
}

export class KrakenExecutionAdapter implements LiveExecutionAdapter {
  constructor(private readonly transport: KrakenTradeTransport) {}
  async submit(intent: LiveExecutionIntent): Promise<ProviderReceipt> {
    if ((intent.operation ?? 'open') === 'open') {
      throw new Error('KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE');
    }
    const params: Record<string, unknown> = { clientOrderId: intent.idempotencyKey };
    return krakenReceipt(await this.transport.createOrder(intent.symbol, intent.type, intent.side, intent.quantity,
      intent.limitPrice, params), intent.idempotencyKey);
  }
  async reconcile(record: LiveExecutionRecord): Promise<ProviderReceipt> {
    if (!record.providerOrderId && !record.receipt?.providerOrderId) throw new Error('KRAKEN_ORDER_ID_UNKNOWN');
    return krakenReceipt(await this.transport.fetchOrder((record.providerOrderId ?? record.receipt?.providerOrderId)!,
      record.intent.symbol), record.intent.idempotencyKey);
  }
  async cancel(record: LiveExecutionRecord): Promise<ProviderReceipt> {
    const id = record.providerOrderId ?? record.receipt?.providerOrderId;
    if (!id) throw new Error('KRAKEN_ORDER_ID_UNKNOWN');
    return krakenReceipt(await this.transport.cancelOrder(id, record.intent.symbol), record.intent.idempotencyKey);
  }
}

export interface MetaApiTradeTransport {
  trade(request: Record<string, unknown>): Promise<unknown>;
  readOrder(providerOrderId: string): Promise<unknown>;
}

function metaApiReceipt(raw: unknown, clientOrderId: string): ProviderReceipt {
  const value = raw as { id?: unknown; orderId?: unknown; positionId?: unknown; stringCode?: unknown; status?: unknown;
    state?: unknown; filledVolume?: unknown; volume?: unknown; currentVolume?: unknown; openPrice?: unknown;
    commission?: unknown; time?: unknown; doneTime?: unknown };
  const code = String(value?.stringCode ?? value?.status ?? value?.state ?? '');
  const status: ProviderReceipt['status'] = /DONE|FILLED/i.test(code) ? 'filled' : /REJECT/i.test(code) ? 'rejected' :
    /CANCEL/i.test(code) ? 'canceled' : /PLACED|OPEN/i.test(code) ? 'open' : 'unknown';
  const providerOrderId = [value?.orderId, value?.id, value?.positionId].find(id => typeof id === 'string' || typeof id === 'number');
  const filled = typeof value?.filledVolume === 'number' ? value.filledVolume :
    /FILLED|DONE/i.test(code) && typeof value?.volume === 'number' && Number(value.currentVolume ?? 0) === 0 ? value.volume : undefined;
  const observed = typeof value?.time === 'number' ? value.time :
    typeof value?.doneTime === 'string' && Number.isFinite(Date.parse(value.doneTime)) ? Date.parse(value.doneTime) : Date.now();
  return { providerOrderId: providerOrderId === undefined ? undefined : String(providerOrderId), clientOrderId, status,
    providerPositionId: value?.positionId === undefined ? undefined : String(value.positionId),
    filledQuantity: filled,
    averagePrice: typeof value?.openPrice === 'number' ? value.openPrice : undefined,
    fees: typeof value?.commission === 'number' ? Math.abs(value.commission) : undefined,
    observedAt: observed };
}

export class MetaApiExecutionAdapter implements LiveExecutionAdapter {
  constructor(private readonly transport: MetaApiTradeTransport) {}
  async submit(intent: LiveExecutionIntent): Promise<ProviderReceipt> {
    if (intent.operation === 'close') {
      const actionType = intent.closeMode === 'partial' ? 'POSITION_PARTIAL' : 'POSITION_CLOSE_ID';
      return metaApiReceipt(await this.transport.trade({ actionType, positionId: intent.providerPositionId,
        ...(intent.closeMode === 'partial' ? { volume: intent.quantity } : {}), comment: intent.idempotencyKey }),
      intent.idempotencyKey);
    }
    const actionType = intent.type === 'market' ? `ORDER_TYPE_${intent.side.toUpperCase()}` :
      `ORDER_TYPE_${intent.side.toUpperCase()}_LIMIT`;
    return metaApiReceipt(await this.transport.trade({ actionType, symbol: intent.symbol.replace('/', ''),
      volume: intent.quantity, openPrice: intent.limitPrice, stopLoss: intent.stopLoss, takeProfit: intent.takeProfit,
      comment: intent.idempotencyKey }), intent.idempotencyKey);
  }
  async reconcile(record: LiveExecutionRecord): Promise<ProviderReceipt> {
    const id = record.providerOrderId ?? record.receipt?.providerOrderId;
    if (!id) throw new Error('METAAPI_ORDER_ID_UNKNOWN');
    return metaApiReceipt(await this.transport.readOrder(id), record.intent.idempotencyKey);
  }
  async cancel(record: LiveExecutionRecord): Promise<ProviderReceipt> {
    const id = record.providerOrderId ?? record.receipt?.providerOrderId;
    if (!id) throw new Error('METAAPI_ORDER_ID_UNKNOWN');
    const receipt = metaApiReceipt(await this.transport.trade({ actionType: 'ORDER_CANCEL', orderId: id,
      comment: record.intent.idempotencyKey }), record.intent.idempotencyKey);
    return receipt.status === 'filled' ? { ...receipt, status: 'canceled' } : receipt;
  }
}
