import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMtPrice } from './mt-read-contract.ts';
import { publicObservation } from '../agents/public-observation.ts';
import type { AgentResult } from '../agents/types';

const now = Date.parse('2026-10-17T10:00:00.000Z');
test('a valid but expired quote has a separate safe error reason and provider timestamp', () => {
  assert.throws(() => parseMtPrice({ symbol: 'EURUSD', bid: 1.1, ask: 1.1001,
    time: new Date(now - 600000).toISOString() }, 'EUR/USD', now), error => {
    const e = error as Error & { observedAt: number; maxAgeMs: number };
    assert.equal(e.name, 'BrokerStaleQuoteError'); assert.equal(e.observedAt, now - 600000);
    assert.equal(e.maxAgeMs, 120000); return true;
  });
});
test('malformed quotes and invalid clocks are never classified as ordinary market staleness', () => {
  for (const [quote, clock] of [
    [{ symbol: 'GBPUSD', bid: 1.1, ask: 1.1001, time: new Date(now - 600000).toISOString() }, now],
    [{ symbol: 'EURUSD', bid: 1.1, ask: 1.1001, time: new Date(now).toISOString() }, NaN],
  ] as const) assert.throws(() => parseMtPrice(quote, 'EUR/USD', clock), { name: 'BrokerValidationError' });
});
test('expired sources cannot be republished with a new bus timestamp', () => {
  const make = (until: number): AgentResult => ({ agent_name: 'sentiment', signal: 'neutral', score: 0, confidence: 0,
    timestamp: new Date(now), reasoning: 'synthetic', data: { available: true, sources: [
      { available: true, source: 'https://example.invalid/public', observed_at: new Date(now - 1000).toISOString(),
        valid_until: new Date(until).toISOString() }] } });
  for (const until of [now - 1, now]) assert.equal(publicObservation(make(until), 'BTC/USD', now), null);
  assert.ok(publicObservation(make(now + 1), 'BTC/USD', now));
});
