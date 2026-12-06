import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRisk, type RiskParams } from './risk-agent';
const base = (): RiskParams => ({ pair: 'BTC/USDT', action: 'buy', entry_price: 100, stop_loss: 95, take_profit: 110,
  position_size_pct: 1, account_balance: 10000, current_drawdown_pct: 0, open_positions: 0, daily_trades_count: 0,
  regime: 'ranging', confidence: 0.9, composite_score: 0.8,
  candles: Array.from({ length: 25 }, (_, i) => ({ timestamp: i * 60000, open: 100, high: 100.01, low: 99.99, close: 100, volume: 100 })) });

test('valid input still runs all nine existing shield levels', async () => {
  const result = await analyzeRisk(base());
  assert.equal((result.data.checks as unknown[]).length, 9);
  assert.equal(result.data.approved, true);
});
test('invalid numeric, direction, counts and candles never approve or compute a fictitious risk', async () => {
  const invalid: Partial<RiskParams>[] = [{ entry_price: NaN }, { account_balance: Infinity }, { position_size_pct: -1 },
    { current_drawdown_pct: -1 }, { daily_drawdown_pct: NaN }, { open_positions: 0.5 }, { daily_trades_count: -1 },
    { stop_loss: 105 }, { confidence: 2 }, { composite_score: NaN }, { max_correlation_with_open_positions: Infinity },
    { candles: [] }, { candles: [{ ...base().candles[0], close: 0 }] }, { candles: [base().candles[1], base().candles[0]] }];
  for (const patch of invalid) {
    const result = await analyzeRisk({ ...base(), ...patch });
    assert.equal(result.data.approved, false, JSON.stringify(patch));
    assert.equal(result.data.max_position_size_pct, 0);
    assert.equal(result.confidence, 0);
    assert.ok(!/NaN|Infinity/.test(result.reasoning));
  }
});
