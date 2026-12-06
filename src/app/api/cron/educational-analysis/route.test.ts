import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import type { NextRequest } from 'next/server';
import type { CoordinatorDecision } from '@/lib/agents/types';

let authorized = false;
let calls = 0;
let rows: Record<string, unknown>[] = [];
let writeError = false;
let candleCount = 200;
let action: 'hold' | 'buy' = 'hold';
mock.module('@/lib/cron-auth', { namedExports: { assertCronAuth: () => authorized ? null : Response.json({}, { status: 401 }) } });
mock.module('@/lib/exchange/kraken-public', { namedExports: { fetchKlines: async () => { calls++; return Array(candleCount).fill({}); } } });
mock.module('@supabase/supabase-js', { namedExports: { createClient: () => ({ from: () => ({ insert: async (row: Record<string, unknown>) => {
  if (!writeError) rows.push(row); return { error: writeError ? { message: 'Synthetic failure' } : null };
} }) }) } });
mock.module('@/lib/ai/coordinator', { namedExports: { coordinate: async ({ pair }: { pair: string }): Promise<CoordinatorDecision> => ({
  action, pair, composite_score: 0.2, confidence: 0.4, entry_price: 0, stop_loss: 0, take_profit: 0,
  position_size_pct: 0, risk_reward_ratio: 0, approved_by_shield: false, created_at: Date.now(), strategy: 'education_only', reasoning: 'Synthetic test',
  agent_results: ['technical', 'sentiment', 'onchain', 'pattern', 'calendar', 'risk'].map(agent_name => ({
    agent_name, signal: 'bullish', score: 0.2, confidence: 0.4, reasoning: 'Synthetic', timestamp: new Date(),
    data: agent_name === 'technical' ? { available: true } : { available: false, error: 'source_unavailable', secret: 'DO_NOT_COPY_PROVIDER_BODY' },
  })),
  analysis_evidence: { availability: 'available', confidence_kind: 'heuristic_uncalibrated', completion_verified: false,
    model_status: 'unavailable_fallback', price_state: 'not_applicable_education_only', latency: { local_total_ms: 25, provider_ms: null } },
}) } });
const { GET } = await import('./route.ts');
const request = new Request('http://localhost/api/cron/educational-analysis') as NextRequest;

test('cron authorization, bounded durable evidence and fail-closed journal/analysis failures', async () => {
  assert.equal((await GET(request)).status, 401); assert.equal(calls, 0);
  authorized = true;
  const response = await GET(request);
  const body = await response.json();
  assert.equal(response.status, 200); assert.equal(rows.length, 3);
  assert.equal(body.decisions.length, 3);
  for (const d of body.decisions) {
    assert.equal(d.available, true); assert.equal(d.action, 'hold');
    assert.equal(d.agents.length, 6); assert.equal(d.agents.filter((a: { admitted: boolean }) => a.admitted).length, 1);
    assert.equal(d.model_status, 'unavailable_fallback'); assert.equal(d.completion_verified, false);
  }
  assert.equal(JSON.stringify([body, rows]).includes('DO_NOT_COPY_PROVIDER_BODY'), false);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  rows = []; candleCount = 199;
  assert.equal((await GET(request)).status, 503); assert.equal(rows.length, 0);
  candleCount = 200; writeError = true;
  assert.equal((await GET(request)).status, 503); assert.equal(rows.length, 0);
  writeError = false; action = 'buy';
  assert.equal((await GET(request)).status, 503); assert.equal(rows.length, 0);
});
