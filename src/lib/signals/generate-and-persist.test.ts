import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';

/*
 * FAULT INJECTION CAMPAIGN - MIDAS SIGNAL PERSISTENCE
 *
 * Target functions:
 * - generateAndPersistSignals: orchestrates signal generation + DB write
 *
 * Invariants:
 * 1. Disables expired signals before generating new ones
 * 2. Partial success (some pairs succeed, some fail) returns failures array
 * 3. All failures → ok: false, generated: 0
 * 4. DB insert error throws after successful generation
 * 5. Returns correct counts for generated and failed signals
 */

test('generateAndPersistSignals: all signals succeed', async (t) => {
  const mockSignals = [
    { pair: 'BTC/USDT', direction: 'buy', strength: 'strong', composite_score: 0.8 },
    { pair: 'ETH/USDT', direction: 'hold', strength: 'moderate', composite_score: 0.5 },
    { pair: 'SOL/USDT', direction: 'sell', strength: 'weak', composite_score: -0.3 },
  ];

  t.mock.module('@/lib/signals/generate-verified-signal', {
    namedExports: {
      generateVerifiedSignal: async (pair: string) => {
        const signal = mockSignals.find((s) => s.pair === pair);
        if (!signal) throw new Error(`No mock for ${pair}`);
        return signal;
      },
    },
  });

  const updateCalls: unknown[] = [];
  const insertCalls: unknown[] = [];

  const mockSupabase = {
    from: (table: string) => ({
      update: (data: unknown) => {
        updateCalls.push({ table, data });
        return {
          lte: () => Promise.resolve({ data: null, error: null }),
        };
      },
      insert: (data: unknown) => {
        insertCalls.push({ table, data });
        return {
          select: () => Promise.resolve({ data: [
            { id: '11111111-1111-4111-8111-111111111111' },
            { id: '22222222-2222-4222-8222-222222222222' },
            { id: '33333333-3333-4333-8333-333333333333' },
          ], error: null }),
        };
      },
    }),
  };

  const { generateAndPersistSignals } = await import(`@/lib/signals/generate-and-persist?case=${1}`);
  const result = await generateAndPersistSignals(mockSupabase as unknown as SupabaseClient);

  assert.equal(result.ok, true, 'ok: true on success');
  assert.equal(result.generated, 3, 'generated: 3');
  assert.equal(result.failures.length, 0, 'no failures');
  assert.equal(updateCalls.length, 1, 'disables expired signals');
  assert.equal(insertCalls.length, 1, 'inserts new signals');
});

test('generateAndPersistSignals: partial success - some pairs fail', async (t) => {
  t.mock.module('@/lib/signals/generate-verified-signal', {
    namedExports: {
      generateVerifiedSignal: async (pair: string) => {
        if (pair === 'BTC/USDT') {
          return { pair: 'BTC/USDT', direction: 'buy', strength: 'strong' };
        }
        if (pair === 'ETH/USDT') {
          throw new Error('Market data unavailable');
        }
        if (pair === 'SOL/USDT') {
          return { pair: 'SOL/USDT', direction: 'hold', strength: 'weak' };
        }
        throw new Error('Unknown pair');
      },
    },
  });

  const mockSupabase = {
    from: (_table: string) => ({
      update: () => ({
        lte: () => Promise.resolve({ data: null, error: null }),
      }),
      insert: () => ({
        select: () => Promise.resolve({ data: [
          { id: '11111111-1111-4111-8111-111111111111' },
          { id: '22222222-2222-4222-8222-222222222222' },
        ], error: null }),
      }),
    }),
  };

  const { generateAndPersistSignals } = await import(`@/lib/signals/generate-and-persist?case=${2}`);
  const result = await generateAndPersistSignals(mockSupabase as unknown as SupabaseClient);

  assert.equal(result.ok, true, 'ok: true when at least one succeeds');
  assert.equal(result.generated, 2, 'generated: 2 (BTC and SOL)');
  assert.equal(result.failures.length, 1, 'one failure');
  assert.equal(result.failures[0].pair, 'ETH/USDT', 'ETH/USDT failed');
  assert(result.failures[0].error.includes('Market data unavailable'), 'error message captured');
});

test('generateAndPersistSignals: all signals fail', async (t) => {
  t.mock.module('@/lib/signals/generate-verified-signal', {
    namedExports: {
      generateVerifiedSignal: async (pair: string) => {
        throw new Error(`No data for ${pair}`);
      },
    },
  });

  const mockSupabase = {
    from: (_table: string) => ({
      update: () => ({
        lte: () => Promise.resolve({ data: null, error: null }),
      }),
      insert: () => {
        throw new Error('Should not be called when no signals generated');
      },
    }),
  };

  const { generateAndPersistSignals } = await import(`@/lib/signals/generate-and-persist?case=${3}`);
  const result = await generateAndPersistSignals(mockSupabase as unknown as SupabaseClient);

  assert.equal(result.ok, false, 'ok: false when all fail');
  assert.equal(result.generated, 0, 'generated: 0');
  assert.equal(result.failures.length, 3, 'all three pairs failed');
  assert(result.failures.every((f: { pair: string; error: string }) => f.error.includes('No data for')), 'all have error messages');
});

test('generateAndPersistSignals: DB insert error throws', async (t) => {
  t.mock.module('@/lib/signals/generate-verified-signal', {
    namedExports: {
      generateVerifiedSignal: async (pair: string) => ({
        pair,
        direction: 'hold',
        strength: 'weak',
      }),
    },
  });

  const mockSupabase = {
    from: (_table: string) => ({
      update: () => ({
        lte: () => Promise.resolve({ data: null, error: null }),
      }),
      insert: () => ({
        select: () => Promise.resolve({ data: null, error: { message: 'Database connection lost' } }),
      }),
    }),
  };

  const { generateAndPersistSignals } = await import(`@/lib/signals/generate-and-persist?case=${4}`);

  await assert.rejects(
    async () => {
      await generateAndPersistSignals(mockSupabase as unknown as SupabaseClient);
    },
    /non confirmé/,
    'Should throw on DB insert error',
  );
});

test('generateAndPersistSignals: disables expired signals before generating', async (t) => {
  let disabledExpiredSignals = false;

  t.mock.module('@/lib/signals/generate-verified-signal', {
    namedExports: {
      generateVerifiedSignal: async (pair: string) => {
        // Verify that expired signals were disabled before we're called
        if (!disabledExpiredSignals) {
          throw new Error('Expected expired signals to be disabled first');
        }
        return { pair, direction: 'hold', strength: 'weak' };
      },
    },
  });

  const mockSupabase = {
    from: (_table: string) => ({
      update: (_data: unknown) => {
        disabledExpiredSignals = true;
        return {
          lte: () => Promise.resolve({ data: null, error: null }),
        };
      },
      insert: () => ({
        select: () => Promise.resolve({ data: [
          { id: '11111111-1111-4111-8111-111111111111' },
          { id: '22222222-2222-4222-8222-222222222222' },
          { id: '33333333-3333-4333-8333-333333333333' },
        ], error: null }),
      }),
    }),
  };

  const { generateAndPersistSignals } = await import(`@/lib/signals/generate-and-persist?case=${5}`);
  const result = await generateAndPersistSignals(mockSupabase as unknown as SupabaseClient);

  assert.equal(result.ok, true, 'Should succeed');
  assert(disabledExpiredSignals, 'Should have disabled expired signals');
});

test('generateAndPersistSignals: handles non-Error rejection reasons', async (t) => {
  t.mock.module('@/lib/signals/generate-verified-signal', {
    namedExports: {
      generateVerifiedSignal: async (pair: string) => {
        if (pair === 'BTC/USDT') {
          return { pair: 'BTC/USDT', direction: 'buy', strength: 'strong' };
        }
        // Reject with a non-Error value
        throw 'String error instead of Error object';
      },
    },
  });

  const mockSupabase = {
    from: (_table: string) => ({
      update: () => ({
        lte: () => Promise.resolve({ data: null, error: null }),
      }),
      insert: () => ({
        select: () => Promise.resolve({ data: [{ id: '11111111-1111-4111-8111-111111111111' }], error: null }),
      }),
    }),
  };

  const { generateAndPersistSignals } = await import(`@/lib/signals/generate-and-persist?case=${6}`);
  const result = await generateAndPersistSignals(mockSupabase as unknown as SupabaseClient);

  assert.equal(result.ok, true, 'Should succeed for BTC');
  assert.equal(result.generated, 1, 'generated: 1');
  assert.equal(result.failures.length, 2, 'ETH and SOL failed');
  // When reason is not an Error, should use fallback message
  assert(
    result.failures.every((f: { pair: string; error: string }) => f.error === 'Echec analyse'),
    'Non-Error rejections use fallback message',
  );
});

test('generateAndPersistSignals: SIGNAL_PAIRS constant is exported', async (t) => {
  // Mock the claude-client dependency to avoid importing server-only package
  t.mock.module('@/lib/ai/claude-client', {
    namedExports: {
      askClaude: async () => ({ decision: { action: 'hold' } }),
    },
  });

  t.mock.module('@/lib/signals/generate-verified-signal', {
    namedExports: {
      generateVerifiedSignal: async () => ({ pair: 'BTC/USDT', direction: 'hold' }),
    },
  });

  const { SIGNAL_PAIRS } = await import(`@/lib/signals/generate-and-persist?case=${7}`);

  assert(Array.isArray(SIGNAL_PAIRS), 'SIGNAL_PAIRS is an array');
  assert(SIGNAL_PAIRS.length === 3, 'Has 3 pairs');
  assert(SIGNAL_PAIRS.includes('BTC/USDT'), 'Includes BTC/USDT');
  assert(SIGNAL_PAIRS.includes('ETH/USDT'), 'Includes ETH/USDT');
  assert(SIGNAL_PAIRS.includes('SOL/USDT'), 'Includes SOL/USDT');
});
