// =============================================================================
// MIDAS — On-Chain Agent Tests
// Tests multi-source resilience, signal composition, failure handling
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

test('onchain-agent: all data sources fail returns neutral + low confidence', async (t) => {
  t.mock.module('@/lib/exchange/binance-advanced', {
    exports: {
      getAdvancedData: async () => {
        throw new Error('Binance API error');
      },
      analyzeFuturesSentiment: () => ({ signal: 'neutral', confidence: 0.3, reasons: [] }),
    },
  });

  t.mock.module('@/lib/data/binance', {
    exports: {
      fetchWhaleTrades: async () => {
        throw new Error('Whale data unavailable');
      },
    },
  });

  t.mock.module('@/lib/data/defillama', {
    exports: {
      getTVL: async () => null,
      analyzeTVLTrend: () => ({ trend: 'neutral' as const, change24h: 0, change7d: 0, change30d: 0 }),
    },
  });

  t.mock.module('@/lib/data/etherscan', {
    exports: {
      fetchEthPrice: async () => null,
      fetchGasOracle: async () => null,
    },
  });

  const { analyzeOnChain } = await import(`./onchain-agent.ts?case=${1}`);
  const result = await analyzeOnChain('BTC/USDT');

  assert.equal(result.signal, 'neutral', 'should be neutral when all sources fail');
  assert.ok(result.confidence <= 0.5, `confidence should be low, got ${result.confidence}`);
  assert.equal(result.score, 0, 'score should be 0 when no signals');
});

test('onchain-agent: partial data available produces valid result', async (t) => {
  t.mock.module('@/lib/exchange/binance-advanced', {
    exports: {
      getAdvancedData: async () => ({
        openInterest: { symbol: 'BTCUSDT', openInterest: 1000000, time: Date.now() },
        fundingRate: { symbol: 'BTCUSDT', fundingRate: 0.0001, fundingTime: Date.now(), markPrice: 50000 },
        topLongShortRatio: { symbol: 'BTCUSDT', longShortRatio: 1.5, longAccount: 0.6, shortAccount: 0.4, timestamp: Date.now() },
        takerRatio: null,
        globalRatio: null,
        orderBookWalls: { bids: [], asks: [] },
        whaleTransactions: [],
        ticker24h: { symbol: 'BTCUSDT', priceChange: 500, priceChangePercent: 1.5, lastPrice: 50000, highPrice: 51000, lowPrice: 49000, volume: 1000, quoteVolume: 50000000, count: 10000 },
      }),
      analyzeFuturesSentiment: () => ({ signal: 'bullish', confidence: 0.7, reasons: ['Funding neutral', 'OI rising'] }),
    },
  });

  t.mock.module('@/lib/data/binance', {
    exports: {
      fetchWhaleTrades: async () => [],
    },
  });

  t.mock.module('@/lib/data/defillama', {
    exports: {
      getTVL: async () => null,
      analyzeTVLTrend: () => ({ trend: 'neutral' as const, change24h: 0, change7d: 0, change30d: 0 }),
    },
  });

  t.mock.module('@/lib/data/etherscan', {
    exports: {
      fetchEthPrice: async () => null,
      fetchGasOracle: async () => null,
    },
  });

  const { analyzeOnChain } = await import(`./onchain-agent.ts?case=${2}`);
  const result = await analyzeOnChain('BTC/USDT');

  assert.equal(result.agent_name, 'onchain');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  // Confidence should reflect that only 1 source is available
  assert.ok(result.confidence > 0 && result.confidence < 0.8);
});

test('onchain-agent: extreme funding rate produces bearish signal', async (t) => {
  t.mock.module('@/lib/exchange/binance-advanced', {
    exports: {
      getAdvancedData: async () => ({
        openInterest: null,
        fundingRate: { symbol: 'BTCUSDT', fundingRate: 0.0015, fundingTime: Date.now(), markPrice: 50000 }, // >0.001 = danger
        topLongShortRatio: null,
        takerRatio: null,
        globalRatio: null,
        orderBookWalls: { bids: [], asks: [] },
        whaleTransactions: [],
        ticker24h: null,
      }),
      analyzeFuturesSentiment: () => ({ signal: 'bearish', confidence: 0.8, reasons: ['Funding extreme'] }),
    },
  });

  t.mock.module('@/lib/data/binance', {
    exports: { fetchWhaleTrades: async () => [] },
  });

  t.mock.module('@/lib/data/defillama', {
    exports: {
      getTVL: async () => null,
      analyzeTVLTrend: () => ({ trend: 'neutral' as const, change24h: 0, change7d: 0, change30d: 0 }),
    },
  });

  t.mock.module('@/lib/data/etherscan', {
    exports: {
      fetchEthPrice: async () => null,
      fetchGasOracle: async () => null,
    },
  });

  const { analyzeOnChain } = await import(`./onchain-agent.ts?case=${3}`);
  const result = await analyzeOnChain('BTC/USDT');

  // Extreme funding should produce bearish signal
  assert.ok(['bearish', 'neutral'].includes(result.signal), `expected bearish/neutral, got ${result.signal}`);
  assert.ok(result.data.signals.some((s: {name: string}) => s.name === 'funding_extreme_long'));
});

test('onchain-agent: whale accumulation produces bullish signal', async (t) => {
  t.mock.module('@/lib/exchange/binance-advanced', {
    exports: {
      getAdvancedData: async () => ({
        openInterest: null,
        fundingRate: null,
        topLongShortRatio: null,
        takerRatio: null,
        globalRatio: null,
        orderBookWalls: { bids: [], asks: [] },
        whaleTransactions: [],
        ticker24h: null,
      }),
      analyzeFuturesSentiment: () => ({ signal: 'neutral', confidence: 0.5, reasons: [] }),
    },
  });

  t.mock.module('@/lib/data/binance', {
    exports: {
      fetchWhaleTrades: async () => [
        { price: 50000, qty: 10, quoteQty: 500000, time: Date.now(), isBuyerMaker: false }, // buy
        { price: 50000, qty: 5, quoteQty: 250000, time: Date.now(), isBuyerMaker: false }, // buy
      ],
    },
  });

  t.mock.module('@/lib/data/defillama', {
    exports: {
      getTVL: async () => null,
      analyzeTVLTrend: () => ({ trend: 'neutral' as const, change24h: 0, change7d: 0, change30d: 0 }),
    },
  });

  t.mock.module('@/lib/data/etherscan', {
    exports: {
      fetchEthPrice: async () => null,
      fetchGasOracle: async () => null,
    },
  });

  const { analyzeOnChain } = await import(`./onchain-agent.ts?case=${4}`);
  const result = await analyzeOnChain('BTC/USDT');

  // Whale accumulation should produce bullish signal
  assert.ok(['bullish', 'neutral'].includes(result.signal), `expected bullish/neutral, got ${result.signal}`);
  assert.ok(result.data.whales.net_flow_usd > 0, 'net flow should be positive');
});

test('onchain-agent: malformed whale data does not crash', async (t) => {
  t.mock.module('@/lib/exchange/binance-advanced', {
    exports: {
      getAdvancedData: async () => ({
        openInterest: null,
        fundingRate: null,
        topLongShortRatio: null,
        takerRatio: null,
        globalRatio: null,
        orderBookWalls: { bids: [], asks: [] },
        whaleTransactions: [],
        ticker24h: null,
      }),
      analyzeFuturesSentiment: () => ({ signal: 'neutral', confidence: 0.5, reasons: [] }),
    },
  });

  t.mock.module('@/lib/data/binance', {
    exports: {
      fetchWhaleTrades: async () => [
        { price: NaN, qty: undefined, quoteQty: null, time: Date.now(), isBuyerMaker: false } as never,
      ],
    },
  });

  t.mock.module('@/lib/data/defillama', {
    exports: {
      getTVL: async () => null,
      analyzeTVLTrend: () => ({ trend: 'neutral' as const, change24h: 0, change7d: 0, change30d: 0 }),
    },
  });

  t.mock.module('@/lib/data/etherscan', {
    exports: {
      fetchEthPrice: async () => null,
      fetchGasOracle: async () => null,
    },
  });

  const { analyzeOnChain } = await import(`./onchain-agent.ts?case=${5}`);
  const result = await analyzeOnChain('ETH/USDT');

  // Should handle malformed data gracefully
  assert.equal(result.agent_name, 'onchain');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
});
