import test from 'node:test';
import assert from 'node:assert/strict';
import market from './market-fixture.cjs';
test('synthetic raw fixture is closed, contiguous, bounded and explicit about faults', () => {
  const now = Date.UTC(2026, 9, 13, 12);
  const url = new URL('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=61&endTime=' + (now - 1));
  const result = market.marketFixture(url, now); assert.equal(result.status, 200); assert.equal(result.body.length, 61);
  for (const [index, bar] of result.body.entries()) { assert.equal(bar[0], now - (61 - index) * 60000); assert.equal(bar[6], bar[0] + 59999); }
  assert.equal(market.marketFixture(url, now, 'incomplete').body.length, 30);
  assert.equal(market.marketFixture(url, now, 'outage').status, 503);
  assert.equal(market.marketFixture(new URL('https://private.invalid/api/v3/klines'), now), null);
  url.searchParams.set('limit', '1001'); assert.equal(market.marketFixture(url, now).status, 400);
  const quote = new URL('https://api.binance.com/api/v3/aggTrades?symbol=BTCUSDT&limit=1');
  assert.equal(market.marketFixture(quote, now).body[0].T, now);
  assert.equal(market.marketFixture(quote, now, 'malformed_quote').body[0].p, 'not-a-price');
  assert.ok(market.marketFixture(quote, now, 'stale').body[0].T < now - 120000);
});
