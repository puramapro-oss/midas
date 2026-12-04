import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { fetchKlinesWithSource, fetchHistoricalKlines, fetchPaperQuote, fetchCoinGeckoOhlc, pairToSymbol } from './binance-public.ts';
import { historicalWindow } from './candle-contract.ts';
const fetchBefore = globalThis.fetch;
const envBefore = { relay: process.env.MIDAS_BINANCE_PROXY_URL, token: process.env.MIDAS_BINANCE_PROXY_TOKEN };
const start = 1_700_000_040_000;
let calls: string[];
let reply: (url: string) => Response;
const bars = (first = start, volume: unknown = '42', price: unknown = '100') => [[first, price, '110', '90', '105', volume, first + 59999], [first + 60000, '100', '110', '90', '105', '42', first + 119999]];
beforeEach(() => {
  calls = []; reply = () => Response.json(bars());
  delete process.env.MIDAS_BINANCE_PROXY_URL; delete process.env.MIDAS_BINANCE_PROXY_TOKEN;
  globalThis.fetch = async (input) => { calls.push(String(input)); return reply(String(input)); };
});
after(() => {
  globalThis.fetch = fetchBefore;
  if (envBefore.relay === undefined) delete process.env.MIDAS_BINANCE_PROXY_URL; else process.env.MIDAS_BINANCE_PROXY_URL = envBefore.relay;
  if (envBefore.token === undefined) delete process.env.MIDAS_BINANCE_PROXY_TOKEN; else process.env.MIDAS_BINANCE_PROXY_TOKEN = envBefore.token;
});
test('valid aligned historical range retains complete bars only', () => {
  assert.deepEqual(historicalWindow(start - 1, start + 120001, '1m', start + 180000), {first:start,endExclusive:start+120000,count:2,step:60000});
});
test('invalid inherited interval never yields a complete empty history', async () => {
  await assert.rejects(fetchHistoricalKlines('BTC/USDT', 'constructor' as '1m', start, start+120000));
  assert.equal(calls.length, 0);
});
for (const now of [NaN, Infinity, -Infinity, start+120000.5]) {
  test(`invalid historical clock ${now} is rejected`, () => assert.throws(() => historicalWindow(start, start+120000, '1m', now)));
}
test('window object null is rejected before fetching', async () => {
  await assert.rejects(fetchKlinesWithSource('BTC/USDT','1m',2,null as never)); assert.equal(calls.length,0);
});
test('out of window direct response is rejected', async () => {
  reply = () => Response.json(bars(start-60000));
  const result = await fetchKlinesWithSource('BTC/USDT','1m',2,{startTime:start,endTime:start+119999});
  assert.equal(result.source,'none'); assert.deepEqual(result.candles,[]);
});
test('out of window relay response is rejected', async () => {
  process.env.MIDAS_BINANCE_PROXY_URL='https://relay.example.test/market'; process.env.MIDAS_BINANCE_PROXY_TOKEN='test-only';
  reply = url => new URL(url).hostname === 'api.binance.com' ? new Response(null,{status:503}) : Response.json(bars(start+120000));
  const result = await fetchKlinesWithSource('BTC/USDT','1m',2,{startTime:start,endTime:start+119999});
  assert.equal(result.source,'none'); assert.equal(calls.length,2);
});
for (const value of ['0x2a','0b101010','0o52','1e-9999']) {
  test(`non-decimal or underflow volume ${value} rejected`, async () => {
    reply=()=>Response.json(bars(start,value));
    assert.equal((await fetchKlinesWithSource('BTC/USDT','1m',2)).source,'none');
  });
}
test('hex prices cannot become a paper quote', async () => {
  reply=()=>Response.json([{p:'0x64',T:Date.now()}]); assert.equal(await fetchPaperQuote('BTC/USDT'),null);
});
test('indicative USD series reject hexadecimal prices', async () => {
  reply=()=>Response.json([[start,'0x64',110,90,105]]); assert.equal(await fetchCoinGeckoOhlc('BTC/USDT','1h'),null);
});
test('non-ASCII pair cannot transform into another symbol', () => assert.throws(()=>pairToSymbol('ß/USDT')));
test('object pretending to be a pair rejected', () => assert.throws(()=>pairToSymbol({trim:()=> 'BTC/USDT'} as never)));
test('valid decimal zero volume and normalized pair accepted', async () => {
  reply=()=>Response.json(bars(start,'0.000','1e2')); const result=await fetchKlinesWithSource(' btc/usdt ','1m',2,{startTime:start,endTime:start+119999});
  assert.equal(result.source,'binance'); assert.equal(result.candles[0].volume,0); assert.equal(result.candles[0].open,100);
});
test('provider refusal never retries through relay', async () => {
  process.env.MIDAS_BINANCE_PROXY_URL='https://relay.example.test/market'; process.env.MIDAS_BINANCE_PROXY_TOKEN='test-only';
  reply=()=>new Response(null,{status:429}); assert.equal((await fetchKlinesWithSource('BTC/USDT','1m',2)).unavailable_reason,'provider_http_429'); assert.equal(calls.length,1);
});
test('a valid recent price remains readable', async () => {
  reply=()=>Response.json([{p:'100.25',T:Date.now()}]); assert.equal((await fetchPaperQuote('BTC/USDT'))?.price,100.25);
});
