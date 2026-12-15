import { createHash } from 'node:crypto';
import type { LiveExecutionAdapter, LiveExecutionIntent, LiveExecutionRecord, ProviderReceipt } from './types';

export interface KrakenTradeTransport {
  fetchOrder(id: string, symbol: string): Promise<unknown>;
  cancelOrder(id: string, symbol: string): Promise<unknown>;
}

type RawOrder = { id?: unknown; clientOrderId?: unknown; status?: unknown; filled?: unknown; average?: unknown;
  symbol?: unknown; type?: unknown; side?: unknown; amount?: unknown; price?: unknown;
  fee?: { cost?: unknown; currency?: unknown }; timestamp?: unknown };

function krakenClientOrderId(intent: LiveExecutionIntent): string {
  return createHash('sha256').update(JSON.stringify([intent.ownerId, intent.provider, intent.idempotencyKey]))
    .digest('hex').slice(0, 32);
}

function krakenReceipt(raw: unknown, intent: LiveExecutionIntent): ProviderReceipt {
  const order = raw as RawOrder;
  if ((order?.clientOrderId != null && order.clientOrderId !== krakenClientOrderId(intent)) ||
      (order?.symbol != null && order.symbol !== intent.symbol)) {
    throw new Error('KRAKEN_RECEIPT_IDENTITY_MISMATCH');
  }
  const statusMap: Record<string, ProviderReceipt['status']> = { open: 'open', closed: 'filled', canceled: 'canceled',
    cancelled: 'canceled', rejected: 'rejected', expired: 'canceled' };
  const filledQuantity = typeof order?.filled === 'number' ? order.filled : undefined;
  const mappedStatus = statusMap[String(order?.status)] ?? 'unknown';
  return { providerOrderId: typeof order?.id === 'string' ? order.id : undefined,
    clientOrderId: intent.idempotencyKey,
    status: mappedStatus === 'open' && (filledQuantity ?? 0) > 0 ? 'partially_filled' : mappedStatus,
    filledQuantity,
    // CCXT price is the requested limit. Only average proves the fill price.
    averagePrice: typeof order?.average === 'number' ? order.average : undefined,
    // The ledger accounts in quote currency. A base-currency fee also changes
    // asset inventory and cannot be silently treated as a quote-currency cost.
    fees: typeof order?.fee?.cost === 'number' && order.fee.currency === intent.symbol.split('/')[1] ? order.fee.cost : undefined,
    observedAt: typeof order?.timestamp === 'number' ? order.timestamp : Date.now() };
}

export function krakenSubmissionRefusal(operation: LiveExecutionIntent['operation']): string {
  // The documented reduce-only margin flag does not qualify a close on the
  // configured spot account. Adding leverage would change the product and risk.
  return operation === 'close' ? 'KRAKEN_REDUCE_ONLY_UNAVAILABLE' : 'KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE';
}

export class KrakenExecutionAdapter implements LiveExecutionAdapter {
  constructor(private readonly transport: KrakenTradeTransport) {}
  async submit(intent: LiveExecutionIntent): Promise<ProviderReceipt> {
    throw new Error(krakenSubmissionRefusal(intent.operation));
  }
  async reconcile(record: LiveExecutionRecord): Promise<ProviderReceipt> {
    if (!record.providerOrderId && !record.receipt?.providerOrderId) throw new Error('KRAKEN_ORDER_ID_UNKNOWN');
    return krakenReceipt(await this.transport.fetchOrder((record.providerOrderId ?? record.receipt?.providerOrderId)!,
      record.intent.symbol), record.intent);
  }
  async observeOpeningCancellation(record: LiveExecutionRecord): Promise<ProviderReceipt> {
    const id = record.providerOrderId ?? record.receipt?.providerOrderId;
    const intent = record.intent;
    if (!id || (intent.operation ?? 'open') !== 'open') throw new Error('KRAKEN_OPEN_ENTRY_NOT_PROVEN');
    const order = await this.transport.fetchOrder(id, intent.symbol) as RawOrder;
    if (order?.id !== id || order.clientOrderId !== krakenClientOrderId(intent) || order.symbol !== intent.symbol ||
        order.type !== intent.type || order.side !== intent.side || order.amount !== intent.quantity) {
      throw new Error('KRAKEN_OPEN_ENTRY_NOT_PROVEN');
    }
    const receipt = krakenReceipt(order, intent);
    if (receipt.status === 'unknown') throw new Error('KRAKEN_OPEN_ENTRY_NOT_PROVEN');
    return receipt;
  }
  async cancel(record: LiveExecutionRecord): Promise<ProviderReceipt> {
    const id = record.providerOrderId ?? record.receipt?.providerOrderId;
    if (!id) throw new Error('KRAKEN_ORDER_ID_UNKNOWN');
    // A timeout or "unknown order" can mean a fill won the cancellation race.
    // Always reread; a still-open order remains open, never implicitly canceled.
    await this.transport.cancelOrder(id, record.intent.symbol).catch(() => undefined);
    // The acknowledgement alone does not include fills racing the cancellation.
    return this.reconcile(record);
  }
}

export interface MetaApiTradeTransport {
  trade(request: Record<string, unknown>): Promise<unknown>;
  readOrder(providerOrderId: string): Promise<unknown>;
}

function metaApiReceipt(raw: unknown, clientOrderId: string, expectedPositionId?: string): ProviderReceipt {
  const value = raw as { id?: unknown; orderId?: unknown; positionId?: unknown; stringCode?: unknown; status?: unknown;
    state?: unknown; filledVolume?: unknown; volume?: unknown; currentVolume?: unknown; openPrice?: unknown;
    commission?: unknown; time?: unknown; doneTime?: unknown };
  const code = String(value?.stringCode ?? value?.status ?? value?.state ?? '').toUpperCase();
  // Request acknowledgements and transitional states are not terminal order states.
  const statuses: Record<string, ProviderReceipt['status']> = {
    TRADE_RETCODE_DONE_PARTIAL: 'partially_filled', ORDER_STATE_PARTIAL: 'partially_filled',
    TRADE_RETCODE_DONE: 'filled', ORDER_STATE_FILLED: 'filled',
    TRADE_RETCODE_REJECT: 'rejected', ORDER_STATE_REJECTED: 'rejected',
    ORDER_STATE_CANCELED: 'canceled', ORDER_STATE_EXPIRED: 'canceled',
    TRADE_RETCODE_PLACED: 'open', ORDER_STATE_PLACED: 'open',
    ERR_NO_ERROR: 'submitted', TRADE_RETCODE_NO_CHANGES: 'submitted', ORDER_STATE_STARTED: 'submitted',
    ORDER_STATE_REQUEST_ADD: 'submitted', ORDER_STATE_REQUEST_MODIFY: 'submitted', ORDER_STATE_REQUEST_CANCEL: 'submitted',
  };
  const status = statuses[code] ?? 'unknown';
  // An MT4 position id is not an order ticket and cannot be used to query order history.
  const providerOrderId = [value?.orderId, value?.id].find(id => typeof id === 'string' || typeof id === 'number');
  const volume = value?.volume, remaining = value?.currentVolume;
  const explicitDifference = typeof volume === 'number' && Number.isFinite(volume) && volume >= 0 &&
    typeof remaining === 'number' && Number.isFinite(remaining) && remaining >= 0 && remaining <= volume ?
      volume - remaining : undefined;
  const filled = typeof value?.filledVolume === 'number' && Number.isFinite(value.filledVolume) && value.filledVolume >= 0 ?
    value.filledVolume : explicitDifference;
  const positionId = typeof value?.positionId === 'string' &&
    /^[A-Za-z0-9._:-]{1,128}$/.test(value.positionId) ? value.positionId : undefined;
  const positionMissing = typeof filled === 'number' && filled > 0 && !positionId;
  const positionMismatch = expectedPositionId !== undefined && positionId !== expectedPositionId;
  const positionUntrusted = positionMissing || positionMismatch;
  const observed = typeof value?.time === 'number' ? value.time :
    typeof value?.doneTime === 'string' && Number.isFinite(Date.parse(value.doneTime)) ? Date.parse(value.doneTime) : Date.now();
  return { providerOrderId: providerOrderId === undefined ? undefined : String(providerOrderId), clientOrderId,
    status: positionUntrusted ? 'unknown' : status,
    providerPositionId: positionUntrusted ? undefined : positionId,
    // A filled order does not prove which MT4 position may subsequently be
    // closed. Keep its order identity for reread, never substitute it for a position.
    filledQuantity: positionUntrusted ? undefined : filled,
    averagePrice: !positionUntrusted && typeof value?.openPrice === 'number' ? value.openPrice : undefined,
    fees: !positionUntrusted && typeof value?.commission === 'number' ? Math.abs(value.commission) : undefined,
    observedAt: observed };
}

export class MetaApiExecutionAdapter implements LiveExecutionAdapter {
  constructor(private readonly transport: MetaApiTradeTransport) {}
  async submit(intent: LiveExecutionIntent): Promise<ProviderReceipt> {
    if (intent.operation === 'close') {
      const actionType = intent.closeMode === 'partial' ? 'POSITION_PARTIAL' : 'POSITION_CLOSE_ID';
      return metaApiReceipt(await this.transport.trade({ actionType, positionId: intent.providerPositionId,
        ...(intent.closeMode === 'partial' ? { volume: intent.quantity } : {}), comment: intent.idempotencyKey }),
      intent.idempotencyKey, intent.providerPositionId);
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
    return metaApiReceipt(await this.transport.readOrder(id), record.intent.idempotencyKey,
      record.intent.operation === 'close' ? record.intent.providerPositionId : undefined);
  }
  async cancel(record: LiveExecutionRecord): Promise<ProviderReceipt> {
    const id = record.providerOrderId ?? record.receipt?.providerOrderId;
    if (!id) throw new Error('METAAPI_ORDER_ID_UNKNOWN');
    await this.transport.trade({ actionType: 'ORDER_CANCEL', orderId: id, comment: record.intent.idempotencyKey })
      .catch(() => undefined);
    // Cancellation may race a fill. Only the subsequent order read proves its outcome.
    return this.reconcile(record);
  }
}
