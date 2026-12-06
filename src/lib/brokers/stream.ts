// =============================================================================
// MIDAS — Broker connectors: market data stream reconnect contract
// Mock-friendly interface — real adapters implement this over a WS client,
// tests drive it by calling simulateDisconnect() directly, no real socket.
// =============================================================================

import { withRetry, type RetryPolicy, DEFAULT_RETRY_POLICY } from './retry.ts';

export type StreamStatus = 'connected' | 'disconnected' | 'reconnecting';
export type StreamListener = (snapshot: { symbol: string; price: number; timestamp: number }) => void;

export interface MarketDataStream {
  status(): StreamStatus;
  subscribe(symbol: string, listener: StreamListener): void;
  unsubscribe(symbol: string): void;
  onStatusChange(handler: (status: StreamStatus) => void): void;
}

/**
 * In-memory stream used by mocks and tests. `simulateDisconnect` lets a test
 * force a drop; `reconnect` resubscribes every previously-subscribed symbol
 * through `connectFn`, retrying with backoff via retry.ts.
 */
export class SimulatedMarketDataStream implements MarketDataStream {
  private currentStatus: StreamStatus = 'connected';
  private readonly listeners = new Map<string, StreamListener>();
  private readonly statusHandlers: Array<(status: StreamStatus) => void> = [];

  private readonly connectFn: () => Promise<void>;

  constructor(connectFn: () => Promise<void> = async () => {}) {
    this.connectFn = connectFn;
  }

  status(): StreamStatus {
    return this.currentStatus;
  }

  subscribe(symbol: string, listener: StreamListener): void {
    this.listeners.set(symbol, listener);
  }

  unsubscribe(symbol: string): void {
    this.listeners.delete(symbol);
  }

  onStatusChange(handler: (status: StreamStatus) => void): void {
    this.statusHandlers.push(handler);
  }

  private setStatus(status: StreamStatus): void {
    this.currentStatus = status;
    for (const handler of this.statusHandlers) handler(status);
  }

  emit(symbol: string, price: number, timestamp = Date.now()): void {
    if (this.currentStatus !== 'connected') return;
    this.listeners.get(symbol)?.({ symbol, price, timestamp });
  }

  simulateDisconnect(reason: string): void {
    void reason;
    this.setStatus('disconnected');
  }

  async reconnect(policy: RetryPolicy = DEFAULT_RETRY_POLICY): Promise<void> {
    this.setStatus('reconnecting');
    await withRetry(async () => {
      await this.connectFn();
    }, { policy: { ...policy, isRetryable: () => true } });
    this.setStatus('connected');
  }

  subscribedSymbols(): string[] {
    return [...this.listeners.keys()];
  }
}
