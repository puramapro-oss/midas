// Audit-only regressions of immutable T1 working-file snapshots.
// Auth, agent outputs, candles and Redis are SYNTHETIC MOCKS. No provider/model I/O.
// Nonzero exit means a protection failed; never interpret this as a product PASS.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';

const requireLocal = createRequire(new URL('../../../package.json', import.meta.url));
const ts = requireLocal('typescript');
const { z } = requireLocal('zod');
const manifest = JSON.parse(readFileSync(new URL('./source-manifest.json', import.meta.url), 'utf8'));
const loaded = new Map();
const started = new Date().toISOString();
const startMs = performance.now();
globalThis.fetch = () => { throw Error('NETWORK_FORBIDDEN'); };

function load(path, imports = {}) {
  const source = readFileSync(new URL(`./snapshot/${path}`, import.meta.url), 'utf8');
  const hash = createHash('sha256').update(source).digest('hex');
  assert.equal(hash, manifest.files[path].sha256, `Snapshot drift: ${path}`);
  loaded.set(path, hash);
  const exports = {};
  const context = vm.createContext({
    exports, Date, Promise, Error, SyntaxError, URL, AbortController,
    setTimeout, clearTimeout,
    process: { env: {} },
    require(name) {
      if (name === 'next/server') return { NextResponse: { json: Response.json } };
      if (name === 'zod') return { z };
      if (!Object.hasOwn(imports, name)) throw Error(`UNMOCKED_IMPORT:${name}`);
      return imports[name];
    },
    fetch: globalThis.fetch,
  });
  vm.runInContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context, { filename: path });
  return exports;
}

const scoring = load('src/lib/ai/scoring.ts');
const projection = load('src/lib/agents/public-observation.ts');
const lifetime = load('src/lib/agents/request-lifetime.ts');

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
function observation(agent, patch = {}) {
  return {
    agent_name: agent, signal: 'bullish', score: 0.4, confidence: 0.8,
    reasoning: 'SYNTHETIC_MOCK_OBSERVATION', timestamp: new Date(),
    data: {
      available: true, availability: 'available', sources: [{
        available: true, source: 'https://example.invalid/synthetic-public-data',
        observed_at: new Date(Date.now() - 1000).toISOString(), valid_until: null,
      }],
    }, ...patch,
  };
}
function fixture(results, { failMacro = false, holdDefi = false } = {}) {
  const events = [];
  const signals = [];
  const heartbeats = new Map();
  const defiPending = deferred();
  let returned = false;
  const redis = {
    async set(key, value) {
      events.push({ op: 'SET_START', key, after_response: returned });
      if (failMacro && key === 'agent:hb:macro') throw Error('SYNTHETIC_REDIS_FAILURE');
      if (holdDefi && key === 'agent:hb:defi') await defiPending.promise;
      heartbeats.set(key, value);
      events.push({ op: 'SET_DONE', key, after_response: returned });
    },
    async get(key) { return heartbeats.get(key) ?? null; },
    async lpush(key, value) {
      signals.unshift(value);
      events.push({ op: 'LPUSH', key, agent: JSON.parse(value).agent, after_response: returned });
    },
    async ltrim() {},
    async lrange() { return signals; },
  };
  const bus = load('src/lib/agents/agent-bus.ts', { '@/lib/cache/upstash': { redis } });
  const auth = { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'SYNTHETIC_ACCOUNT_A' } } }) } }) };
  const imports = {
    '@/lib/supabase/server': auth,
    '@/lib/agents/agent-bus': bus,
    '@/lib/agents/public-observation': projection,
    '@/lib/agents/request-lifetime': lifetime,
    '@/lib/ai/scoring': scoring,
    '@/lib/exchange/binance-public': { fetchKlinesWithSource: async () => { throw Error('UNEXPECTED_CANDLE_FETCH'); } },
  };
  for (const [name, fn] of Object.entries({
    macro: 'analyzeMacro', defi: 'analyzeDefi', memory: 'analyzeMemory', sentiment: 'analyzeSentiment',
    onchain: 'analyzeOnChain', calendar: 'analyzeCalendar', technical: 'analyzeTechnical',
    pattern: 'analyzePatterns', risk: 'analyzeRisk', execution: 'analyzeExecution',
  })) {
    imports[`@/lib/agents/${name}-agent`] = { [fn]: async () => {
      assert.ok(Object.hasOwn(results, name), `Unexpected synthetic agent: ${name}`);
      return results[name];
    } };
  }
  const { POST } = load('src/app/api/agents/run/route.ts', imports);
  return { POST, bus, events, signals, defiPending, markReturned: () => { returned = true; } };
}
function request(agents, signal) {
  return new Request('https://example.invalid/api/agents/run', {
    method: 'POST', body: JSON.stringify({ pair: 'BTC/USDT', agents }), signal,
  });
}

const cases = [];
async function runCase(id, fn) {
  const begin = performance.now();
  try {
    const { evidence, actual, expected } = await fn();
    let status = 'PASS_PROTECTION_LOCAL_MOCK_ONLY';
    try { assert.deepEqual(actual, expected); }
    catch { status = 'FAIL_PROTECTION_REPRODUCED'; }
    cases.push({ id, status, expected, actual, evidence, local_ms: performance.now() - begin });
  } catch (error) {
    cases.push({ id, status: 'HARNESS_ERROR', error: String(error), local_ms: performance.now() - begin });
  }
}

await runCase('C01_PARALLEL_FAILURE_THEN_ABORT_AND_LATE_PUBLICATION', async () => {
  const f = fixture({ macro: observation('macro'), defi: observation('defi') }, { failMacro: true, holdDefi: true });
  const controller = new AbortController();
  const response = await f.POST(request(['macro', 'defi'], controller.signal));
  const body = await response.json();
  f.markReturned();
  assert.equal(response.status, 503);
  assert.equal(body.error, 'AGENT_BUS_WRITE_UNCONFIRMED');
  assert.equal(body.publication, 'unknown');
  assert.equal(f.signals.length, 0);
  assert.ok(f.events.some(e => e.key === 'agent:hb:defi' && e.op === 'SET_START'));
  controller.abort();
  f.defiPending.resolve();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  return {
    expected: 0, actual: f.events.filter(e => e.op === 'LPUSH' && e.after_response).length,
    evidence: { response_status: response.status, body, aborted_after_response: controller.signal.aborted, events: f.events },
  };
});

for (const variant of ['contradictory_availability', 'neutral_with_directional_score']) {
  await runCase(`C02_${variant.toUpperCase()}`, async () => {
    const result = observation('onchain');
    if (variant === 'contradictory_availability') result.data.availability = 'unavailable';
    else result.signal = 'neutral'; // score remains +0.4, outside existing neutral band.
    assert.equal(scoring.admitObservations([result]).length, 0);
    const f = fixture({ onchain: result });
    const response = await f.POST(request(['onchain']));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.consensus.available, false);
    const signals = await f.bus.readRecentSignals(30);
    return {
      expected: 0, actual: signals.length,
      evidence: {
        input: { available: result.data.available, availability: result.data.availability, score: result.score, signal: result.signal, confidence: result.confidence },
        admitted_count: 0, response_status: response.status, publication: body.publication,
        consensus: body.consensus,
        published: signals.map(s => ({ agent: s.agent, direction: s.direction, confidence: s.confidence, available: s.data.available, freshness: s.data.freshness, current: s.data.current })),
      },
    };
  });
}

const result = {
  kind: 'ISOLATED_MOCK_REGRESSIONS_NOT_PRODUCT_VALIDATION', utc_start: started,
  utc_end: new Date().toISOString(), node: process.version, typescript: ts.version,
  audited_head_base: manifest.head_before, source_kind: 'T1_WORKING_FILES_SNAPSHOT_NOT_COMMITTED_BLOBS',
  command: `${process.execPath} ${fileURLToPath(import.meta.url)}`,
  loaded_sources: Object.fromEntries(loaded), cases,
  local_total_ms: performance.now() - startMs,
  provider_ms: null, provider_calls: 0, network_calls: 0,
  limits: 'VM route with synthetic auth/agents/Redis; no Next middleware, RLS, browser, provider or real cancellation proof.',
};
writeFileSync(new URL('./probe-results.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
for (const c of cases) console.log(`${c.id}: ${c.status} expected=${c.expected} actual=${c.actual}${c.error ? ` ${c.error}` : ''}`);
console.log(`local_total_ms=${result.local_total_ms.toFixed(2)} provider_ms=NOT_RUN`);
process.exitCode = cases.some(c => c.status !== 'PASS_PROTECTION_LOCAL_MOCK_ONLY') ? 1 : 0;
