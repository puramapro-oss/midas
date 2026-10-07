// =============================================================================
// MIDAS — Technical Agent Tests
// Vérifie invariants, gestion d'erreurs, edge cases
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '@/lib/agents/types';
import { analyzeTechnical } from './technical-agent';

// Helper pour créer des candles de test
function createCandles(count: number, priceStart = 50000, priceVariance = 0): Candle[] {
  const candles: Candle[] = [];
  const baseTime = Date.now() - count * 60000;

  for (let i = 0; i < count; i++) {
    const variance = priceVariance > 0 ? (Math.random() - 0.5) * priceVariance : 0;
    const price = priceStart + variance;
    candles.push({
      timestamp: baseTime + i * 60000,
      open: price,
      high: price + Math.abs(variance) * 0.1,
      low: price - Math.abs(variance) * 0.1,
      close: price,
      volume: 100 + Math.random() * 50,
    });
  }

  return candles;
}

test('analyzeTechnical — empty candles array returns neutral with error', async () => {
  const result = await analyzeTechnical('BTC/USDT', []);

  assert.equal(result.agent_name, 'technical');
  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
  assert.equal(result.confidence, 0);
  assert.ok(result.reasoning.includes('insuffisantes'), 'reasoning should mention insufficient data');
  assert.ok(result.data.error, 'should have error in data');
});

test('analyzeTechnical — single candle returns neutral with error', async () => {
  const candles = createCandles(1);
  const result = await analyzeTechnical('BTC/USDT', candles);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
  assert.equal(result.confidence, 0);
  assert.ok(result.data.error === 'insufficient_data');
});

test('analyzeTechnical — less than 200 candles returns error', async () => {
  const candles = createCandles(150);
  const result = await analyzeTechnical('BTC/USDT', candles);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.confidence, 0);
  assert.equal(result.data.error, 'insufficient_data');
  assert.ok(result.reasoning.includes('150'));
});

test('analyzeTechnical — flat price series returns neutral without crash', async () => {
  // Tous les prix identiques (variance 0)
  const candles = createCandles(250, 50000, 0);

  // Ne devrait PAS throw
  const result = await analyzeTechnical('BTC/USDT', candles);

  assert.ok(result, 'should return a result');
  assert.equal(result.agent_name, 'technical');
  // Score devrait être proche de 0 (pas d'indicateurs valides avec prix plats)
  assert.ok(Math.abs(result.score) < 1.0, `score should be bounded, got ${result.score}`);
});

test('analyzeTechnical — valid candles returns bounded score', async () => {
  const candles = createCandles(250, 50000, 2000);
  const result = await analyzeTechnical('BTC/USDT', candles);

  assert.equal(result.agent_name, 'technical');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  // Score composite devrait être dans [-1, 1] (weighted average de scores bornés)
  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  // Confidence devrait être dans [0, 1]
  assert.ok(result.confidence >= 0 && result.confidence <= 1, `confidence ${result.confidence} should be in [0, 1]`);
});

test('analyzeTechnical — result contains regime and atr_value in data', async () => {
  const candles = createCandles(250, 50000, 2000);
  const result = await analyzeTechnical('BTC/USDT', candles);

  assert.ok('regime' in result.data, 'data should contain regime');
  assert.ok('atr_value' in result.data, 'data should contain atr_value');

  const regime = result.data.regime;
  const validRegimes = [
    'strong_bull',
    'weak_bull',
    'ranging',
    'weak_bear',
    'strong_bear',
    'crash',
    'high_volatility',
    'low_volatility',
  ];
  assert.ok(validRegimes.includes(regime as string), `regime ${regime} should be valid`);

  assert.equal(typeof result.data.atr_value, 'number', 'atr_value should be a number');
  assert.ok((result.data.atr_value as number) >= 0, 'atr_value should be non-negative');
});

test('analyzeTechnical — doesnt throw on internal scorer errors', async () => {
  // Cas extrême qui pourrait causer des erreurs dans les scorers
  const candles = createCandles(250, 0.0001, 0.00001); // Très petits prix

  // Devrait retourner un résultat neutre, pas throw
  const result = await analyzeTechnical('BTC/USDT', candles);

  assert.ok(result, 'should return result even with extreme values');
  assert.equal(result.agent_name, 'technical');
});

test('analyzeTechnical — all indicator scores are bounded', async () => {
  const candles = createCandles(250, 50000, 2000);
  const result = await analyzeTechnical('BTC/USDT', candles);

  const data = result.data as { indicators?: Array<{ name: string; score: number }> };
  assert.ok(data.indicators, 'should have indicators in data');

  for (const indicator of data.indicators) {
    // Tous les scores individuels devraient être dans [-1, 1]
    assert.ok(
      indicator.score >= -1.0 && indicator.score <= 1.0,
      `${indicator.name} score ${indicator.score} should be in [-1, 1]`
    );

    // Vérifier que le score n'est pas NaN
    assert.ok(!isNaN(indicator.score), `${indicator.name} score should not be NaN`);
  }
});

test('analyzeTechnical — reasoning is non-empty string', async () => {
  const candles = createCandles(250, 50000, 2000);
  const result = await analyzeTechnical('BTC/USDT', candles);

  assert.equal(typeof result.reasoning, 'string');
  assert.ok(result.reasoning.length > 0, 'reasoning should not be empty');
});

test('analyzeTechnical — timestamp is recent Date', async () => {
  const candles = createCandles(250, 50000, 2000);
  const before = new Date();
  const result = await analyzeTechnical('BTC/USDT', candles);
  const after = new Date();

  assert.ok(result.timestamp instanceof Date);
  assert.ok(result.timestamp >= before && result.timestamp <= after);
});
