import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { historicalFixtureResponse, backtestFaultResponse } from './kraken-fixture.mjs';
const pinned = JSON.parse(readFileSync('/work/source/audits/midas-t4-20261012/positive-backtest-c6d1764/fixture.json', 'utf8'));
const url = new URL('https://api.kraken.com/0/public/OHLC?' + new URLSearchParams({ pair: 'XBTUSDT', interval: '240', since: String(pinned.candles[0].timestamp / 1000) }));
test('raw Kraken envelope preserves every independent candle without computing a result', async () => {
  const body = await historicalFixtureResponse(url, { method: 'GET' }).json();
  assert.deepEqual(body.error, []);
  assert.deepEqual(body.result.XBTUSDT.map(row => ({ timestamp: row[0] * 1000, open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[6]) })), pinned.candles);
  assert.equal(body.result.XBTUSDT.length, 180);
});
test('unknown origins, paths, methods and altered query cannot enter the fixture', () => {
  assert.equal(historicalFixtureResponse('https://api.binance.com/api/v3/klines'), null);
  assert.equal(historicalFixtureResponse('https://api.kraken.com/0/private/AddOrder'), null);
  assert.throws(() => historicalFixtureResponse(url, { method: 'POST' }));
  assert.throws(() => historicalFixtureResponse(new URL(url + '&pair=XBTUSDT')));
  assert.throws(() => historicalFixtureResponse(new URL(url.toString().replace('240', '60'))));
});
test('missing and stale observations are actual raw faults', async () => {
  const missing = await (await backtestFaultResponse(url, {}, 'incomplete')).json();
  const stale = await (await backtestFaultResponse(url, {}, 'stale')).json();
  assert.equal(missing.result.XBTUSDT.length, 179);
  assert.equal(missing.result.XBTUSDT[40][0], pinned.candles[41].timestamp / 1000);
  assert.equal(stale.result.XBTUSDT.at(-1)[0], pinned.candles.at(-1).timestamp / 1000 - 14400);
});
test('malformed bytes and HTTP errors remain transport failures', async () => {
  await assert.rejects((await backtestFaultResponse(url, {}, 'malformed')).json());
  for (const code of ['401', '403', '429', '500']) {
    const reply = await backtestFaultResponse(url, {}, code);
    assert.equal(reply.status, Number(code));
    assert.equal(reply.headers.get('Retry-After'), code === '429' ? '1' : null);
  }
});
test('timeout waits for actual abort, never fabricates an HTTP response', async () => {
  const abort = new AbortController();
  const promise = backtestFaultResponse(url, { signal: abort.signal }, 'timeout');
  const reason = new Error('qualified transport abort'); abort.abort(reason);
  await assert.rejects(promise, error => error === reason);
});
