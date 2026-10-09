// =============================================================================
// MIDAS — Agent Bus Tests
// Vérifie heartbeats, signals, gestion d'erreur Redis
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { AgentHeartbeat, AgentSignal } from './agent-bus';

test('readAllHeartbeats — missing/expired heartbeat returns stopped', async (t) => {
  const mockRedis = {
    get: t.mock.fn(async (key: string) => {
      // Simuler heartbeat expiré (clé n'existe plus)
      if (key === 'agent:hb:technical') {
        return null;
      }
      // Heartbeat valide pour master
      if (key === 'agent:hb:master') {
        return {
          name: 'master',
          status: 'running',
          last_beat_ms: Date.now(),
          last_error: null,
        } as AgentHeartbeat;
      }
      return null;
    }),
    set: t.mock.fn(async () => {}),
    lpush: t.mock.fn(async () => 1),
    ltrim: t.mock.fn(async () => 'OK'),
    lrange: t.mock.fn(async () => []),
  };

  t.mock.module('@/lib/cache/upstash', {
    exports: { redis: mockRedis },
  });

  const { readAllHeartbeats } = await import(`./agent-bus.ts?case=${1}`);
  const result = await readAllHeartbeats();

  const technicalHb = result.find((hb: AgentHeartbeat) => hb.name === 'technical');
  assert.ok(technicalHb, 'technical heartbeat should exist in result');
  assert.equal(technicalHb.status, 'stopped', 'expired heartbeat should be marked stopped');
  assert.equal(technicalHb.last_beat_ms, 0, 'stopped agent should have last_beat_ms = 0');

  const masterHb = result.find((hb: AgentHeartbeat) => hb.name === 'master');
  assert.ok(masterHb, 'master heartbeat should exist');
  assert.equal(masterHb.status, 'running', 'valid heartbeat should be running');
});

test('readAllHeartbeats — Redis error during read returns status: error', async (t) => {
  const mockRedis = {
    get: t.mock.fn(async (key: string) => {
      if (key === 'agent:hb:technical') {
        throw new Error('Redis connection refused');
      }
      return null;
    }),
    set: t.mock.fn(async () => {}),
    lpush: t.mock.fn(async () => 1),
    ltrim: t.mock.fn(async () => 'OK'),
    lrange: t.mock.fn(async () => []),
  };

  t.mock.module('@/lib/cache/upstash', {
    exports: { redis: mockRedis },
  });

  const { readAllHeartbeats } = await import(`./agent-bus.ts?case=${2}`);
  const result = await readAllHeartbeats();

  const technicalHb = result.find((hb: AgentHeartbeat) => hb.name === 'technical');
  assert.ok(technicalHb, 'technical heartbeat should exist in result');
  assert.equal(technicalHb.status, 'error', 'Redis error should result in status: error');
  assert.equal(technicalHb.last_error, 'Redis unreachable');
});

test('readRecentSignals — drops malformed JSON entries', async (t) => {
  const validSignal: AgentSignal = {
    agent: 'technical',
    type: 'confluence',
    direction: 'bullish',
    confidence: 0.8,
    reasoning: 'Test signal',
    ts: Date.now(),
  };

  const mockRedis = {
    get: t.mock.fn(async () => null),
    set: t.mock.fn(async () => {}),
    lpush: t.mock.fn(async () => 1),
    ltrim: t.mock.fn(async () => 'OK'),
    lrange: t.mock.fn(async () => [
      JSON.stringify(validSignal),
      '{invalid json',
      'not an object',
      JSON.stringify(validSignal),
    ]),
  };

  t.mock.module('@/lib/cache/upstash', {
    exports: { redis: mockRedis },
  });

  const { readRecentSignals } = await import(`./agent-bus.ts?case=${3}`);
  const result = await readRecentSignals(10);

  assert.equal(result.length, 2, 'should filter out malformed entries');
  assert.equal(result[0].agent, 'technical');
  assert.equal(result[1].agent, 'technical');
});

test('publishSignal — verifies ltrim bounds (SIGNAL_MAX)', async (t) => {
  const ltrimCalls: Array<{ start: number; stop: number }> = [];

  const mockRedis = {
    get: t.mock.fn(async () => null),
    set: t.mock.fn(async () => {}),
    lpush: t.mock.fn(async () => 1),
    ltrim: t.mock.fn(async (key: string, start: number, stop: number) => {
      ltrimCalls.push({ start, stop });
      return 'OK';
    }),
    lrange: t.mock.fn(async () => []),
  };

  t.mock.module('@/lib/cache/upstash', {
    exports: { redis: mockRedis },
  });

  const { publishSignal, AGENT_NAMES } = await import(`./agent-bus.ts?case=${4}`);

  const signal: AgentSignal = {
    agent: AGENT_NAMES[0],
    type: 'test',
    direction: 'neutral',
    confidence: 0.5,
    reasoning: 'Test',
    ts: Date.now(),
  };

  await publishSignal(signal);

  assert.equal(ltrimCalls.length, 1, 'ltrim should be called once');
  assert.equal(ltrimCalls[0].start, 0, 'ltrim should start at 0');
  assert.equal(ltrimCalls[0].stop, 199, 'ltrim should stop at SIGNAL_MAX - 1 (199 for max 200)');
});

test('publishHeartbeat — silent catch doesnt hide valid heartbeat', async (t) => {
  const setCalls: Array<{ key: string; value: unknown }> = [];

  const mockRedis = {
    get: t.mock.fn(async () => null),
    set: t.mock.fn(async (key: string, value: unknown, _options?: unknown) => {
      setCalls.push({ key, value });
    }),
    lpush: t.mock.fn(async () => 1),
    ltrim: t.mock.fn(async () => 'OK'),
    lrange: t.mock.fn(async () => []),
  };

  t.mock.module('@/lib/cache/upstash', {
    exports: { redis: mockRedis },
  });

  const { publishHeartbeat, AGENT_NAMES } = await import(`./agent-bus.ts?case=${5}`);

  const hb: AgentHeartbeat = {
    name: AGENT_NAMES[2], // technical
    status: 'running',
    last_beat_ms: Date.now(),
  };

  await publishHeartbeat(hb);

  assert.equal(setCalls.length, 1, 'redis.set should be called');
  assert.equal(setCalls[0].key, 'agent:hb:technical');
  assert.deepEqual(setCalls[0].value, hb);
});

test('readRecentSignals — returns empty array on Redis error', async (t) => {
  const mockRedis = {
    get: t.mock.fn(async () => null),
    set: t.mock.fn(async () => {}),
    lpush: t.mock.fn(async () => 1),
    ltrim: t.mock.fn(async () => 'OK'),
    lrange: t.mock.fn(async () => {
      throw new Error('Redis error');
    }),
  };

  t.mock.module('@/lib/cache/upstash', {
    exports: { redis: mockRedis },
  });

  const { readRecentSignals } = await import(`./agent-bus.ts?case=${6}`);
  const result = await readRecentSignals(10);

  assert.deepEqual(result, [], 'should return empty array on Redis error');
});
