// Exact route source executed with synthetic auth/storage/model/bus only.
// This does not exercise Next middleware, real RLS or provider cancellation.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { publicObservation } from '../agents/public-observation.ts';
import { admitObservations, calculateCompositeScore } from './scoring.ts';
import { agentRequestLifetime, AgentRequestInterrupted } from '../agents/request-lifetime.ts';

class AIUnavailableError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

function loadRoute(path: string, imports: Record<string, unknown>) {
  const exports: Record<string, unknown> = {};
  const context = vm.createContext({
    exports, Date, Promise, SyntaxError, Error,
    process: { env: {} },
    require(name: string) {
      if (name === 'next/server') return { NextResponse: { json: Response.json } };
      if (name === 'zod') return { z };
      if (!(name in imports)) throw Error(`UNMOCKED_IMPORT:${name}`);
      return imports[name];
    },
    fetch() { throw Error('NETWORK_FORBIDDEN'); },
  });
  const source = readFileSync(new URL(`../../app/api/${path}/route.ts`, import.meta.url), 'utf8');
  vm.runInContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return exports.POST as (request: Request) => Promise<Response>;
}

function request(body: unknown, signal?: AbortSignal) {
  return new Request('https://example.invalid/api/test', { method: 'POST', body: JSON.stringify(body), signal });
}

function conversationFixture(path: 'chat' | 'partner/coach', owner: string | null = 'A', storageError = false) {
  const calls: string[] = [];
  const filters: Record<string, unknown> = {};
  const supabase = {
    auth: { getUser: async () => { calls.push('auth'); return { data: { user: { id: 'A' } } }; } },
    from(table: string) {
      calls.push(table);
      assert.equal(table, 'conversations', 'No profile/history/write before consent');
      const chain = {
        select(value: string) { assert.equal(value, 'id'); return chain; },
        eq(key: string, value: unknown) { filters[key] = value; return chain; },
        async maybeSingle() {
          return { data: owner === filters.user_id ? { id: filters.id } : null, error: storageError ? { message: 'DB_SECRET_CANARY' } : null };
        },
      };
      return chain;
    },
  };
  const POST = loadRoute(path, {
    'next/headers': { cookies: async () => ({ getAll: () => [] }) },
    '@/lib/supabase/request-client': { createReadOnlyServerClient: () => supabase },
    '@supabase/supabase-js': { createClient() { calls.push('admin'); throw Error('ADMIN_FORBIDDEN'); } },
    '@/lib/ai/claude-client': {
      AIUnavailableError,
      assertPersonalMemoryAvailable(userId: string) { calls.push(`consent:${userId}`); throw new AIUnavailableError('MEMORY_CONSENT_UNAVAILABLE'); },
      askClaudeWithHistoryResult() { calls.push('model'); throw Error('MODEL_FORBIDDEN'); },
    },
    '@/lib/ai/system-prompts': { CHAT_SYSTEM_PROMPT: 'STABLE_SYSTEM_RULES' },
    '@/lib/ai/chat-context': { buildLiveContext() { throw Error('SOURCES_FORBIDDEN'); } },
    '@/lib/utils/constants': { PLAN_LIMITS: {} },
    '@/lib/utils/rate-limiter': { checkRouteRateLimit() { throw Error('QUOTA_WRITE_FORBIDDEN'); }, rateLimitHeaders: () => ({}) },
  });
  return { POST, calls, filters };
}

test('MOCK chat: account B cannot supply history to account A; revoked/missing owner is denied', async () => {
  for (const owner of ['B', null]) {
    const f = conversationFixture('chat', owner);
    const response = await f.POST(request({ message: 'hello', conversationId: '00000000-0000-4000-8000-000000000002' }));
    assert.equal(response.status, 404);
    assert.equal(f.filters.user_id, 'A');
    assert.deepEqual(f.calls, ['auth', 'conversations']);
  }
});

test('MOCK chat: storage failure is unavailable and never exposes database text', async () => {
  const f = conversationFixture('chat', 'A', true);
  const response = await f.POST(request({ message: 'hello', conversationId: '00000000-0000-4000-8000-000000000001' }));
  assert.equal(response.status, 503);
  assert.equal((await response.text()).includes('CANARY'), false);
  assert.deepEqual(f.calls, ['auth', 'conversations']);
});

test('MOCK chat/coach: consent unavailable and repeated mission attempts cause zero writes or model calls', async () => {
  for (const path of ['chat', 'partner/coach'] as const) {
    const f = conversationFixture(path);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await f.POST(request({ message: 'hello' }));
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'MEMORY_CONSENT_UNAVAILABLE' });
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    assert.deepEqual(f.calls, ['auth', 'consent:A', 'auth', 'consent:A']);
    const aborted = new AbortController(); aborted.abort();
    const response = await f.POST(request({ message: 'hello' }, aborted.signal));
    assert.equal(response.status, 499);
    assert.equal(f.calls.length, 4);
  }
});

function dispatcherFixture(options: { heartbeat?: (value: Record<string, unknown>) => Promise<void>; publicationError?: boolean } = {}) {
  const calls: string[] = [];
  const signals: Array<Record<string, unknown>> = [];
  const heartbeats: Array<Record<string, unknown>> = [];
  let finish: (() => void) | undefined;
  let delayed = false;
  const imports: Record<string, unknown> = {
    '@/lib/supabase/server': { createClient: async () => ({ auth: { getUser: async () => { calls.push('auth'); return { data: { user: { id: 'A' } } }; } } }) },
    '@/lib/agents/agent-bus': { AGENT_NAMES: ['technical', 'sentiment', 'onchain', 'macro', 'defi', 'risk', 'memory', 'execution'], publishHeartbeat: async (r: Record<string, unknown>) => { heartbeats.push(r); await options.heartbeat?.(r); }, publishSignal: async (r: Record<string, unknown>) => { signals.push(r); if (options.publicationError) throw Error('AGENT_BUS_WRITE_UNCONFIRMED'); } },
    '@/lib/agents/request-lifetime': { agentRequestLifetime, AgentRequestInterrupted },
    '@/lib/agents/public-observation': { publicObservation },
    '@/lib/ai/scoring': { admitObservations, calculateCompositeScore },
    '@/lib/exchange/binance-public': { fetchKlinesWithSource: async () => ({ candles: [], source: 'unavailable' }) },
  };
  for (const [name, symbol] of Object.entries({ macro: 'analyzeMacro', defi: 'analyzeDefi', memory: 'analyzeMemory', sentiment: 'analyzeSentiment', onchain: 'analyzeOnChain', calendar: 'analyzeCalendar', technical: 'analyzeTechnical', pattern: 'analyzePatterns', risk: 'analyzeRisk', execution: 'analyzeExecution' })) {
    imports[`@/lib/agents/${name}-agent`] = { [symbol]: async (_pair: string, scope?: unknown) => {
      calls.push(name);
      if (name === 'memory') assert.equal(JSON.stringify(scope), JSON.stringify({ userId: 'A', isPaper: true }));
      if (name === 'macro' && delayed) await new Promise<void>(resolve => { finish = resolve; });
      if (name === 'sentiment') throw Error('PRIVATE_AGENT_CANARY');
      return { agent_name: name, signal: 'neutral', score: 0, confidence: 0, reasoning: name === 'memory' ? 'PRIVATE_HISTORY_CANARY' : 'mock observation', data: { kind: 'simulation', available: true, sources: [{ available: true, source: 'https://example.invalid/public', observed_at: new Date().toISOString() }] }, timestamp: new Date() };
    } };
  }
  return { POST: loadRoute('agents/run', imports), calls, signals, heartbeats, delay: () => { delayed = true; }, finish: () => finish?.() };
}

test('MOCK dispatcher: duplicate agents run once, skipped candles preserve labels and memory never publishes', async () => {
  const f = dispatcherFixture();
  const response = await f.POST(request({ agents: ['technical', 'memory', 'memory', 'macro', 'sentiment'], pair: 'BTC/USDT' }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.agents_run, ['memory', 'macro', 'sentiment']);
  assert.deepEqual(body.agents_skipped, ['technical']);
  assert.deepEqual(f.calls, ['auth', 'memory', 'macro', 'sentiment']);
  assert.equal(body.results[2].agent_name, 'sentiment');
  assert.equal(body.results[2].data.availability, 'unavailable');
  assert.equal(JSON.stringify([...f.signals, ...f.heartbeats]).includes('PRIVATE'), false);
  assert.equal(f.signals.some(s => s.agent === 'memory'), false);
  assert.equal(f.heartbeats.some(s => s.name === 'memory'), false);
  assert.deepEqual(f.signals.map(s => s.agent), ['macro']);
  assert.equal(f.heartbeats.find(s => s.name === 'sentiment')?.status, 'error');
});

test('MOCK dispatcher: pre-abort prevents dispatch, mid-flight abort discards result without retry', async () => {
  const f = dispatcherFixture();
  const before = new AbortController(); before.abort();
  assert.equal((await f.POST(request({ agents: ['macro'] }, before.signal))).status, 499);
  assert.equal(f.calls.length, 0);
  f.delay();
  const during = new AbortController();
  const pending = f.POST(request({ agents: ['macro'] }, during.signal));
  for (let i = 0; i < 30 && !f.calls.includes('macro'); i++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(f.calls.includes('macro'));
  during.abort();
  assert.equal((await pending).status, 499);
  f.finish();
  assert.deepEqual(f.calls, ['auth', 'macro']);
  assert.equal(f.signals.length, 0);
});

test('MOCK dispatcher: cancellation during heartbeat prevents late signal publication', async () => {
  const controller = new AbortController();
  let finish: (() => void) | undefined;
  const f = dispatcherFixture({ heartbeat: async value => {
    if (value.name === 'macro') await new Promise<void>(resolve => { finish = resolve; });
  } });
  const pending = f.POST(request({ agents: ['macro'] }, controller.signal));
  for (let i = 0; i < 50 && !finish; i++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(finish); controller.abort();
  assert.equal((await pending).status, 499);
  finish(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.signals.length, 0);
});

test('MOCK dispatcher: partial bus write returns unknown and is not retried', async () => {
  const f = dispatcherFixture({ publicationError: true });
  const response = await f.POST(request({ agents: ['macro'] }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'AGENT_BUS_WRITE_UNCONFIRMED', publication: 'unknown' });
  assert.equal(f.signals.length, 1);
});

test('MOCK dispatcher: malformed JSON cannot implicitly launch all agents', async () => {
  const f = dispatcherFixture();
  const response = await f.POST(new Request('https://example.invalid/api/test', { method: 'POST', body: '{' }));
  assert.equal(response.status, 400);
  assert.deepEqual(f.calls, ['auth']);
});
