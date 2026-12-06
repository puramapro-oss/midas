import type { Candle } from './types';
import { CANDLE_INTERVAL_MS } from '../exchange/candle-contract';

/** Qualification of an input series, not a provider receipt or trading permission.
 * Historical calculations may still be displayed, but cannot vote as current data.
 * Candle timestamps follow the existing exchange contract: opening time in ms.
 */
export function candleObservation(candles: Candle[], minimum: number, now = Date.now()) {
  const step = candles.length > 1 ? candles[1].timestamp - candles[0].timestamp : 0;
  const last = candles.at(-1)?.timestamp;
  let reason: string | null = null;
  if (candles.length < minimum) reason = 'insufficient_data';
  else if (!Number.isSafeInteger(now) || !Object.values(CANDLE_INTERVAL_MS).some(value => value === step)) reason = 'invalid_candle_interval';
  else if (candles.some((c, i) =>
    !Number.isSafeInteger(c.timestamp) || c.timestamp <= 0 ||
    [c.open, c.high, c.low, c.close].some(value => !Number.isFinite(value) || value <= 0) ||
    !Number.isFinite(c.volume) || c.volume < 0 || c.high < Math.max(c.open, c.close, c.low) ||
    c.low > Math.min(c.open, c.close, c.high) ||
    (i > 0 && c.timestamp - candles[i - 1].timestamp !== step))) reason = 'invalid_candle_series';
  else if (last === undefined || last + step > now) reason = 'unclosed_or_future_candle';
  else if (now - (last + step) >= step) reason = 'stale_candles';
  return {
    available: reason === null,
    availability: reason === null ? 'available' : 'unavailable',
    unavailable_reason: reason,
    source: 'input_candles',
    timestamp_basis: 'open',
    candle_count: candles.length,
    interval_ms: step > 0 ? step : null,
    last_closed_at_ms: Number.isSafeInteger(last) && step > 0 ? last! + step : null,
    assessed_at_ms: now,
    confidence_kind: 'heuristic_uncalibrated',
    completion_verified: false,
  };
}
