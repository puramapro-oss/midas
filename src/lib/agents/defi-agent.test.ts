// =============================================================================
// MIDAS — DeFi Agent Tests
// Tests failure modes: network errors, empty data, malformed responses
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

test('defi-agent: all data sources fail returns neutral + low confidence', async (t) => {
  // Mock global fetch to throw
  t.mock.method(global, 'fetch', async () => {
    throw new Error('Network failure');
  });

  const { analyzeDefi } = await import(`./defi-agent.ts?case=${1}`);
  const result = await analyzeDefi('BTC/USDT');

  assert.equal(result.signal, 'neutral', 'should be neutral when all sources fail');
  assert.ok(result.confidence <= 0.6, `confidence should be low when data unavailable, got ${result.confidence}`);
  assert.ok(
    result.reasoning.includes('indisponible') || result.reasoning.includes('données'),
    `reasoning should mention unavailability: ${result.reasoning}`
  );
  assert.equal(result.score, 0, 'score should be 0 when no data');
});

test('defi-agent: malformed TVL data (missing fields) does not crash', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('historicalChainTvl')) {
      return Response.json([
        { date: '2024-01-01' }, // missing tvl/totalLiquidityUSD
        { date: '2024-01-02' },
      ]);
    }
    return Response.json([]);
  });

  const { analyzeDefi } = await import(`./defi-agent.ts?case=${2}`);
  const result = await analyzeDefi('ETH/USDT');

  assert.equal(result.agent_name, 'defi');
  assert.equal(result.signal, 'neutral');
  // Should handle missing fields gracefully, treating them as 0
  assert.ok(result.data.tvl_delta_pct === null || typeof result.data.tvl_delta_pct === 'number');
});

test('defi-agent: empty array responses return neutral', async (t) => {
  t.mock.method(global, 'fetch', async () => {
    return Response.json([]);
  });

  const { analyzeDefi } = await import(`./defi-agent.ts?case=${3}`);
  const result = await analyzeDefi('SOL/USDT');

  assert.equal(result.signal, 'neutral');
  assert.ok(result.data.tvl_delta_pct === null);
  assert.ok(result.data.stablecoins_delta_pct === null);
});

test('defi-agent: TVL increasing returns bullish signal', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('historicalChainTvl')) {
      const base = 100_000_000_000;
      return Response.json(
        Array.from({ length: 10 }, (_, i) => ({
          date: new Date(Date.now() - (9 - i) * 86400000).toISOString(),
          tvl: base + i * 10_000_000_000, // TVL increasing
        }))
      );
    }
    if (url.includes('stablecoincharts')) {
      return Response.json(
        Array.from({ length: 10 }, (_, i) => ({
          date: new Date(Date.now() - (9 - i) * 86400000).toISOString(),
          totalCirculatingUSD: { peggedUSD: 50_000_000_000 + i * 1_000_000_000 },
        }))
      );
    }
    return Response.json([]);
  });

  const { analyzeDefi } = await import(`./defi-agent.ts?case=${4}`);
  const result = await analyzeDefi('BTC/USDT');

  assert.equal(result.signal, 'bullish', 'increasing TVL + stablecoins should be bullish');
  assert.ok(result.score > 0.15, 'score should be positive');
  assert.ok(result.confidence > 0.5, 'confidence should be elevated with real data');
});

test('defi-agent: TVL decreasing returns bearish signal', async (t) => {
  t.mock.method(global, 'fetch', async (url: string) => {
    if (url.includes('historicalChainTvl')) {
      const base = 100_000_000_000;
      return Response.json(
        Array.from({ length: 10 }, (_, i) => ({
          date: new Date(Date.now() - (9 - i) * 86400000).toISOString(),
          tvl: base - i * 10_000_000_000, // TVL decreasing
        }))
      );
    }
    if (url.includes('stablecoincharts')) {
      return Response.json(
        Array.from({ length: 10 }, (_, i) => ({
          date: new Date(Date.now() - (9 - i) * 86400000).toISOString(),
          totalCirculatingUSD: { peggedUSD: 50_000_000_000 - i * 1_000_000_000 },
        }))
      );
    }
    return Response.json([]);
  });

  const { analyzeDefi } = await import(`./defi-agent.ts?case=${5}`);
  const result = await analyzeDefi('BTC/USDT');

  assert.equal(result.signal, 'bearish', 'decreasing TVL + stablecoins should be bearish');
  assert.ok(result.score < -0.15, 'score should be negative');
});

test('defi-agent: HTTP error returns neutral + low confidence', async (t) => {
  t.mock.method(global, 'fetch', async () => {
    return new Response('Internal Server Error', { status: 500, statusText: 'Internal Server Error' });
  });

  const { analyzeDefi } = await import(`./defi-agent.ts?case=${6}`);
  const result = await analyzeDefi('AVAX/USDT');

  assert.equal(result.signal, 'neutral');
  assert.ok(result.confidence <= 0.6, 'confidence should be low on HTTP error');
});
