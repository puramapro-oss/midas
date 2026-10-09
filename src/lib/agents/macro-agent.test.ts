// =============================================================================
// MIDAS — Macro Agent Tests
// Tests failure modes: API errors, malformed data, timeout scenarios
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

test('macro-agent: all data sources fail returns neutral + low confidence', async (t) => {
  t.mock.method(global, 'fetch', async () => {
    throw new Error('Network timeout');
  });

  const { analyzeMacro } = await import(`./macro-agent.ts?case=${1}`);
  const result = await analyzeMacro('BTC/USDT');

  assert.equal(result.signal, 'neutral', 'should be neutral when all sources fail');
  assert.ok(result.confidence <= 0.6, `confidence should be low when data unavailable, got ${result.confidence}`);
  assert.ok(
    result.reasoning.includes('indisponible'),
    `reasoning should mention unavailability: ${result.reasoning}`
  );
});

test('macro-agent: malformed Fear & Greed response does not crash', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('alternative.me')) {
      return Response.json({ data: [] }); // empty data array
    }
    // FRED CSV
    return new Response('DATE,DGS10\n2024-01-01,invalid', { status: 200 });
  });

  const { analyzeMacro } = await import(`./macro-agent.ts?case=${2}`);
  const result = await analyzeMacro('ETH/USDT');

  assert.equal(result.agent_name, 'macro');
  assert.equal(result.signal, 'neutral');
  assert.ok(result.data.fear_greed === null || typeof result.data.fear_greed === 'number');
});

test('macro-agent: Fear & Greed extreme fear returns bullish (contrarian)', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('alternative.me')) {
      return Response.json({
        data: [{ value: '15', value_classification: 'Extreme Fear', timestamp: '1234567890' }],
      });
    }
    // FRED returns valid 10Y yield
    return new Response('DATE,DGS10\n2024-01-01,3.5', { status: 200 });
  });

  const { analyzeMacro } = await import(`./macro-agent.ts?case=${3}`);
  const result = await analyzeMacro('BTC/USDT');

  assert.equal(result.signal, 'bullish', 'extreme fear should trigger contrarian bullish signal');
  assert.ok(result.score > 0.15, 'score should be positive');
  assert.ok(result.reasoning.includes('Fear') || result.reasoning.includes('capitulation'));
});

test('macro-agent: Fear & Greed extreme greed returns bearish (contrarian)', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('alternative.me')) {
      return Response.json({
        data: [{ value: '85', value_classification: 'Extreme Greed', timestamp: '1234567890' }],
      });
    }
    return new Response('DATE,DGS10\n2024-01-01,3.5', { status: 200 });
  });

  const { analyzeMacro } = await import(`./macro-agent.ts?case=${4}`);
  const result = await analyzeMacro('BTC/USDT');

  assert.equal(result.signal, 'bearish', 'extreme greed should trigger contrarian bearish signal');
  assert.ok(result.score < -0.15, 'score should be negative');
  assert.ok(result.reasoning.includes('Greed') || result.reasoning.includes('euphorie'));
});

test('macro-agent: high 10Y yields add bearish pressure', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('alternative.me')) {
      return Response.json({
        data: [{ value: '50', value_classification: 'Neutral', timestamp: '1234567890' }],
      });
    }
    // High 10Y yield
    return new Response('DATE,DGS10\n2024-01-01,5.2', { status: 200 });
  });

  const { analyzeMacro } = await import(`./macro-agent.ts?case=${5}`);
  const result = await analyzeMacro('ETH/USDT');

  // Should have bearish contribution from high yields
  assert.ok(result.score < 0, 'high yields should contribute bearish signal');
  assert.ok(result.reasoning.includes('Taux 10Y') && result.reasoning.includes('5.2'));
});

test('macro-agent: HTTP error on one source uses available data', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('alternative.me')) {
      return new Response('Service Unavailable', { status: 503 });
    }
    // FRED works
    return new Response('DATE,DGS10\n2024-01-01,3.0', { status: 200 });
  });

  const { analyzeMacro } = await import(`./macro-agent.ts?case=${6}`);
  const result = await analyzeMacro('SOL/USDT');

  assert.equal(result.agent_name, 'macro');
  // Should still produce a result using the available FRED data
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  assert.ok(result.reasoning.includes('indisponible') || result.reasoning.includes('Taux'));
});

test('macro-agent: empty FRED CSV returns null', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('alternative.me')) {
      return Response.json({
        data: [{ value: '50', value_classification: 'Neutral', timestamp: '1234567890' }],
      });
    }
    return new Response('DATE,DGS10\n', { status: 200 }); // only header
  });

  const { analyzeMacro } = await import(`./macro-agent.ts?case=${7}`);
  const result = await analyzeMacro('BTC/USDT');

  assert.equal(result.signal, 'neutral');
  assert.ok(result.data.dgs10 === null);
});
