// =============================================================================
// MIDAS — Calendar Agent Tests
// Tests failure modes: network error, timeout, empty data, malformed data
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

test('calendar-agent: network failure returns neutral + low confidence + honest reasoning', async (t) => {
  t.mock.module('@/lib/data/coinmarketcal', {
    exports: {
      getUpcomingEvents: async () => {
        throw new Error('Network error');
      },
      assessEventImpact: () => ({ daysUntil: 0, impact: 'low' as const, sentiment: 'neutral' as const }),
    },
  });

  const { analyzeCalendar } = await import(`./calendar-agent.ts?case=${1}`);
  const result = await analyzeCalendar('BTC/USDT');

  assert.equal(result.signal, 'neutral', 'signal should be neutral on fetch failure');
  assert.ok(result.confidence <= 0.35, `confidence should be low, got ${result.confidence}`);
  assert.ok(
    result.reasoning.includes('0 events') || result.reasoning.includes('fallback'),
    'reasoning should mention data unavailability'
  );
  assert.equal(result.data.source, 'fallback', 'source should indicate fallback');
});

test('calendar-agent: empty events array returns neutral + clear reasoning', async (t) => {
  t.mock.module('@/lib/data/coinmarketcal', {
    exports: {
      getUpcomingEvents: async () => [],
      assessEventImpact: () => ({ daysUntil: 0, impact: 'low' as const, sentiment: 'neutral' as const }),
    },
  });

  const { analyzeCalendar } = await import(`./calendar-agent.ts?case=${2}`);
  const result = await analyzeCalendar('ETH/USDT');

  assert.equal(result.signal, 'neutral');
  assert.equal(result.confidence, 0.3, 'confidence should be 0.3 for zero events');
  assert.ok(result.reasoning.includes('0 events'), 'reasoning should mention zero events');
  assert.equal(result.data.source, 'fallback');
});

test('calendar-agent: malformed event (missing fields) does not crash', async (t) => {
  t.mock.module('@/lib/data/coinmarketcal', {
    exports: {
      getUpcomingEvents: async () => [
        {
          id: '1',
          title: '',
          description: '',
          date_event: new Date(Date.now() + 2 * 86400000).toISOString(),
          categories: [],
          is_hot: false,
        } as never,
      ],
      assessEventImpact: () => ({ daysUntil: 2, impact: 'low' as const, sentiment: 'neutral' as const }),
    },
  });

  const { analyzeCalendar } = await import(`./calendar-agent.ts?case=${3}`);
  const result = await analyzeCalendar('SOL/USDT');

  assert.equal(result.agent_name, 'calendar');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  assert.ok(result.confidence >= 0 && result.confidence <= 1);
});

test('calendar-agent: successful fetch with bullish event returns bullish signal', async (t) => {
  const futureDate = new Date(Date.now() + 3 * 86400000).toISOString();

  t.mock.module('@/lib/data/coinmarketcal', {
    exports: {
      getUpcomingEvents: async () => [
        {
          id: '123',
          title: 'Bitcoin Halving Event',
          description: 'Major halving event for Bitcoin network',
          date_event: futureDate,
          categories: ['Blockchain', 'Halving'],
          source: 'Official',
          is_hot: true,
          vote_count: 500,
          positive_vote_count: 450,
          confidence_pct: 90,
          coins: [{ id: 'btc', symbol: 'BTC', name: 'Bitcoin' }],
        },
      ],
      assessEventImpact: () => ({ daysUntil: 3, impact: 'high' as const, sentiment: 'bullish' as const }),
    },
  });

  const { analyzeCalendar } = await import(`./calendar-agent.ts?case=${4}`);
  const result = await analyzeCalendar('BTC/USDT');

  assert.equal(result.signal, 'bullish', 'halving event should produce bullish signal');
  assert.ok(result.confidence > 0.4, 'confidence should be elevated with real event');
  assert.ok(result.reasoning.includes('Halving') || result.reasoning.includes('halving'));
});

test('calendar-agent: unlock event returns bearish/neutral signal', async (t) => {
  const futureDate = new Date(Date.now() + 5 * 86400000).toISOString();

  t.mock.module('@/lib/data/coinmarketcal', {
    exports: {
      getUpcomingEvents: async () => [
        {
          id: '456',
          title: 'Major Token Unlock Event',
          description: 'Large unlock of vesting tokens',
          date_event: futureDate,
          categories: ['Unlock'],
          source: 'Official',
          is_hot: true,
          vote_count: 300,
          positive_vote_count: 100,
          confidence_pct: 85,
          coins: [{ id: 'eth', symbol: 'ETH', name: 'Ethereum' }],
        },
      ],
      assessEventImpact: () => ({ daysUntil: 5, impact: 'high' as const, sentiment: 'bearish' as const }),
    },
  });

  const { analyzeCalendar } = await import(`./calendar-agent.ts?case=${5}`);
  const result = await analyzeCalendar('ETH/USDT');

  // Unlock should apply -0.10 adjustment, likely resulting in bearish or neutral
  assert.ok(['bearish', 'neutral'].includes(result.signal), `unlock event should be bearish/neutral, got ${result.signal}`);
  assert.ok(result.reasoning.toLowerCase().includes('unlock'), 'reasoning should mention unlock');
});
