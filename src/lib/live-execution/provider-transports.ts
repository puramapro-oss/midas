import { createHash } from 'node:crypto';
import type { Exchange } from 'ccxt';
import { createExchangeClient } from '@/lib/exchange/ccxt-client';
import type { KrakenTradeTransport, MetaApiTradeTransport } from './adapters';
import { isMetaApiBrokerSymbol } from './metaapi-symbol';

export function createKrakenTradeTransport(apiKey: string, secret: string): KrakenTradeTransport & { close(): Promise<void> } {
  const exchange: Exchange = createExchangeClient('kraken', { apiKey, secret, testnet: false });
  return {
    createOrder: (symbol, type, side, amount, price, params) => exchange.createOrder(symbol, type, side, amount, price, params),
    fetchOrder: (id, symbol) => exchange.fetchOrder(id, symbol),
    cancelOrder: (id, symbol) => exchange.cancelOrder(id, symbol),
    close: async () => { await exchange.close?.(); },
  };
}

type MetaApiTransportOptions = {
  token: string;
  accountId: string;
  region: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export type MetaApiMarginOrder = {
  symbol: string; type: 'ORDER_TYPE_BUY' | 'ORDER_TYPE_SELL'; volume: number; openPrice: number;
};

function shortClientId(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length < 8) return undefined;
  return `MD_${createHash('sha256').update(value).digest('hex').slice(0, 16)}`;
}

export function createMetaApiTradeTransport(options: MetaApiTransportOptions): MetaApiTradeTransport & {
  calculateMargin(order: MetaApiMarginOrder): Promise<number>;
} {
  if (!options.token.trim() || !options.accountId.trim() || !/^[a-z0-9-]{2,32}$/.test(options.region)) {
    throw new Error('INVALID_METAAPI_CONFIGURATION');
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const base = `https://mt-client-api-v1.${options.region}.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(options.accountId)}`;

  async function request(path: string, init?: RequestInit): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${base}${path}`, {
        ...init,
        // Never forward the account token to a redirect target.
        redirect: 'error',
        signal: controller.signal,
        headers: { Accept: 'application/json', 'auth-token': options.token,
          ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
      });
      if (!response.ok) {
        const error = new Error(`METAAPI_HTTP_${response.status}`);
        Object.assign(error, { status: response.status });
        throw error;
      }
      // Reading headers is not completion: keep the timeout active while a
      // provider is sending a slow or interrupted JSON response body.
      return await response.json();
    } finally { clearTimeout(timer); }
  }

  return {
    async calculateMargin(order) {
      if (!isMetaApiBrokerSymbol(order.symbol) ||
          !['ORDER_TYPE_BUY', 'ORDER_TYPE_SELL'].includes(order.type) ||
          !Number.isFinite(order.volume) || order.volume <= 0 || !Number.isFinite(order.openPrice) || order.openPrice <= 0) {
        throw new Error('METAAPI_MARGIN_INPUT_INVALID');
      }
      const result = await request('/calculate-margin', { method: 'POST', body: JSON.stringify(order) });
      const margin = (result as { margin?: unknown } | null)?.margin;
      if (typeof margin !== 'number' || !Number.isFinite(margin) || margin < 0) throw new Error('METAAPI_MARGIN_RESPONSE_INVALID');
      return margin;
    },
    async trade(input) {
      const requestBody = { ...input };
      const clientId = shortClientId(requestBody.comment);
      delete requestBody.comment;
      if (clientId) requestBody.clientId = clientId;
      return request('/trade', { method: 'POST', body: JSON.stringify(requestBody) });
    },
    async readOrder(providerOrderId) {
      const id = encodeURIComponent(providerOrderId);
      try { return await request(`/orders/${id}?refreshTerminalState=true`); }
      catch (error) {
        if (!(error instanceof Error) || (error as Error & { status?: number }).status !== 404) throw error;
        const history = await request(`/history-orders/ticket/${id}`);
        if (!Array.isArray(history) || history.length !== 1) throw new Error('METAAPI_ORDER_NOT_FOUND');
        const order = history[0] as Record<string, unknown>;
        const positionId = typeof order.positionId === 'string' ? order.positionId : providerOrderId;
        const deals = await request(`/history-deals/position/${encodeURIComponent(positionId)}`);
        if (!Array.isArray(deals) || deals.length === 0) return order;
        const related = deals.filter(value => value && typeof value === 'object' &&
          String((value as Record<string, unknown>).orderId ?? '') === providerOrderId);
        if (!related.length) return order;
        const volume = related.reduce((sum, value) => sum + Number((value as Record<string, unknown>).volume ?? 0), 0);
        const notional = related.reduce((sum, value) => {
          const deal = value as Record<string, unknown>;
          return sum + Number(deal.volume ?? 0) * Number(deal.price ?? 0);
        }, 0);
        const commission = related.reduce((sum, value) => {
          const deal = value as Record<string, unknown>;
          return sum + Math.abs(Number(deal.commission ?? 0)) + Math.abs(Number(deal.swap ?? 0));
        }, 0);
        return { ...order, filledVolume: volume, openPrice: volume > 0 ? notional / volume : undefined, commission };
      }
    },
  };
}
