// Audit transport only: the same independent T4 candles in Kraken's raw format.
// No API result, financial computation, permission or application code is replaced.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync('/work/source/audits/midas-t4-20261012/positive-backtest-c6d1764/fixture.json', 'utf8'));

export function historicalFixtureResponse(input, init, pinned = fixture) {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.origin !== 'https://api.kraken.com' || url.pathname !== '/0/public/OHLC') return null;
  assert.equal(init?.method ?? 'GET', 'GET');
  assert.equal(url.username + url.password + url.hash, '');
  assert.deepEqual([...url.searchParams].sort(), [
    ['interval', '240'], ['pair', 'XBTUSDT'], ['since', String(pinned.candles[0].timestamp / 1000)],
  ]);
  const rows = pinned.candles.map(c => [c.timestamp / 1000, String(c.open), String(c.high),
    String(c.low), String(c.close), String(c.close), String(c.volume), 1]);
  return Response.json({ error: [], result: { XBTUSDT: rows, last: rows.at(-1)[0] } });
}

export async function backtestFaultResponse(input, init, mode = 'positive') {
  const valid = historicalFixtureResponse(input, init);
  if (!valid || mode === 'positive') return valid;
  assert.ok(['malformed', 'incomplete', 'stale', '401', '403', '429', '500', 'timeout'].includes(mode));
  if (mode === 'malformed') return new Response('{unfinished', { headers: { 'Content-Type': 'application/json' } });
  if (/^\d+$/.test(mode)) return Response.json({ error: ['SYNTHETIC_HISTORY_FAILURE'] }, {
    status: Number(mode), headers: mode === '429' ? { 'Retry-After': '1' } : {},
  });
  if (mode === 'timeout') {
    assert.ok(init?.signal);
    return new Promise((resolve, reject) => {
      if (init.signal.aborted) reject(init.signal.reason);
      else init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
    });
  }
  const body = await valid.json();
  if (mode === 'incomplete') body.result.XBTUSDT.splice(40, 1);
  if (mode === 'stale') for (const row of body.result.XBTUSDT) row[0] -= 14400;
  return Response.json(body);
}
