import test from 'node:test';
import assert from 'node:assert/strict';
const base = () => ({ pair: 'BTC/USDT', action: 'buy' as const, entry_price: 100, stop_loss: 95, take_profit: 110,
  position_size_usd: 100, candles: Array.from({ length: 5 }, (_, i) => ({ timestamp: i * 60000, open: 100, high: 100.1, low: 99.9, close: 100, volume: 100 })) });

test('the execution agent returns a private simulation without publishing account-specific inputs', async t => {
  const signals: Array<Record<string, unknown>> = [];
  t.mock.module('./agent-bus', { namedExports: { publishHeartbeat: async () => {}, publishSignal: async (value: Record<string, unknown>) => { signals.push(value); } } });
  const { analyzeExecution } = await import(`./execution-agent.ts?${'valid'}`);
  const result = await analyzeExecution(base());
  assert.equal(result.data.executable, false); assert.equal(result.data.price_basis, 'ohlc_simulation');
  assert.ok(!/maker|taker|-0.025|bid\/ask/.test(result.reasoning));
  assert.equal(signals.length, 0);
});
test('invalid market or numeric evidence does not yield an execution-ready signal', async t => {
  t.mock.module('./agent-bus', { namedExports: { publishHeartbeat: async () => {}, publishSignal: async () => {} } });
  const { analyzeExecution } = await import(`./execution-agent.ts?${'invalid'}`);
  for (const patch of [{ entry_price: NaN }, { position_size_usd: Infinity }, { pair: 'BTC/USD' },
    { candles: [{ ...base().candles[0], close: 0 }] }, { candles: [...base().candles].reverse() }]) {
    const result = await analyzeExecution({ ...base(), ...patch });
    assert.equal(result.signal, 'bearish'); assert.equal(result.confidence, 0);
    assert.ok(!/NaN|Infinity/.test(result.reasoning));
  }
});
