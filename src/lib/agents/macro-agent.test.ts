// Offline fixtures only: every fetch and bus effect is intercepted.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';

let serial = 0;
const observed = Math.floor(Date.now() / 1000) - 60;
async function run(t: TestContext, fng: unknown, csv: string) {
  const published: unknown[] = [];
  t.mock.module('./agent-bus', { namedExports: {
    publishSignal: async (s: unknown) => { published.push(s); },
    publishHeartbeat: async (s: unknown) => { published.push(s); },
  } });
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    if (fng === 'ERROR') throw new Error('synthetic provider failure');
    return String(url).includes('alternative.me') ? Response.json(fng) : new Response(csv);
  });
  const { analyzeMacro } = await import(`./macro-agent.ts?fixture=${++serial}`);
  try { return { result: await analyzeMacro('BTC/USDT'), published }; } finally { t.mock.reset(); }
}
const fear = (value: string, timestamp: unknown = String(observed)) => ({data:[{value,value_classification:'fixture',timestamp}]});

test('macro: total failure is unavailable, not a confident neutral; no internal bus effects', async t => {
  const {result,published}=await run(t,'ERROR','');
  assert.equal(result.confidence,0); assert.equal(result.score,0);
  assert.equal(result.data.available,false); assert.equal(result.data.availability,'unavailable');
  assert.ok(result.data.unavailable_reason); assert.match(result.reasoning,/indisponible/);
  assert.deepEqual(published,[]);
});
for(const [value,signal] of [['15','bullish'],['85','bearish'],['50','neutral']] as const) {
  test(`macro: nominal ${signal}, dated observations preserved`,async t=>{
    const {result,published}=await run(t,fear(value),'DATE,DGS10\n2026-10-01,3.5');
    assert.equal(result.signal,signal); assert.equal(result.data.available,true);
    assert.equal(result.data.availability,'available'); assert.deepEqual(published,[]);
    const sources=result.data.sources as Array<Record<string,unknown>>;
    assert.equal(sources[0].observed_at,new Date(observed*1000).toISOString());
    assert.equal(sources[1].observed_at,'2026-10-01T00:00:00.000Z');
    assert.equal(sources[0].freshness,'unknown');
    assert.equal(result.data.confidence_kind,'heuristic_uncalibrated');
  });
}
test('macro: malformed values and missing/future dates cannot become evidence',async t=>{
  for(const input of [fear('NaN'),fear('Infinity'),fear('15junk'),fear('-1'),fear('101'),fear(''),fear('15',null),fear('15',String(observed+86400)),{data:[]}]) {
    const {result}=await run(t,input,'DATE,DGS10\n2026-10-01,Infinity');
    assert.equal(result.confidence,0); assert.equal(result.data.available,false);
  }
});
test('macro: invalid FRED chronology and dates rejected; a dated partial source survives',async t=>{
  for(const csv of ['DATE,DGS10\n,5.2','DATE,DGS10\n2099-01-01,5.2',
    'DATE,DGS10\n2026-02-30,5.2','DATE,DGS10\n2026-10-01,3\n2026-09-01,5',
    'DATE,DGS10\n2026-10-01,3\n2026-10-01,5','DATE,DGS10\n2026-10-01,5junk']) {
    const {result}=await run(t,fear('15'),csv);
    assert.equal(result.data.dgs10,null); assert.equal(result.data.availability,'partial');
    assert.equal(result.signal,'bullish');
  }
  const {result}=await run(t,{data:[]},'DATE,DGS10\n2026-10-01,5.2\n2026-10-02,.');
  assert.equal(result.data.dgs10,5.2); assert.equal(result.signal,'bearish');
});
