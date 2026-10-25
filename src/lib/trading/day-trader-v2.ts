import type { Candle } from '@/types/trading';

export type DayTraderMarketState = 'open' | 'closed' | 'unknown' | 'connection_error';

export type OpeningRangeBreakoutStatus =
  | 'triggered'
  | 'waiting'
  | 'forming'
  | 'market_closed'
  | 'unavailable';

export type OpeningRangeBreakoutReason =
  | 'closed_candle_breakout'
  | 'breakout_not_confirmed'
  | 'volume_confirmation_missing'
  | 'opening_range_forming'
  | 'confirmation_candle_forming'
  | 'market_closed'
  | 'market_state_unknown'
  | 'market_connection_error'
  | 'stale_market_data'
  | 'invalid_configuration'
  | 'invalid_candle'
  | 'misaligned_candle'
  | 'duplicate_candle'
  | 'missing_candle';

export interface OpeningRangeBreakoutInput {
  candles: readonly Candle[];
  sessionStartMs: number;
  asOfMs: number;
  barIntervalMs: number;
  openingRangeBars?: number;
  minVolumeRatio?: number;
  maxCompletedCandleAgeMs: number;
  marketState: DayTraderMarketState;
}

export interface OpeningRangeBreakoutResult {
  schema_version: 1;
  analysis_only: true;
  order_authorized: false;
  status: OpeningRangeBreakoutStatus;
  reason: OpeningRangeBreakoutReason;
  evaluated_at: number;
  opening_range: { high: number; low: number; bars: number } | null;
  confirmation_candle_timestamp: number | null;
  volume_ratio: number | null;
}

function result(
  input: OpeningRangeBreakoutInput,
  status: OpeningRangeBreakoutStatus,
  reason: OpeningRangeBreakoutReason,
  openingRange: OpeningRangeBreakoutResult['opening_range'] = null,
  confirmationTimestamp: number | null = null,
  volumeRatio: number | null = null,
): OpeningRangeBreakoutResult {
  return {
    schema_version: 1,
    analysis_only: true,
    order_authorized: false,
    status,
    reason,
    evaluated_at: input.asOfMs,
    opening_range: openingRange,
    confirmation_candle_timestamp: confirmationTimestamp,
    volume_ratio: volumeRatio,
  };
}

function isValidCandle(candle: Candle): boolean {
  return [candle.timestamp, candle.open, candle.high, candle.low, candle.close, candle.volume]
    .every(Number.isFinite)
    && candle.timestamp >= 0
    && candle.volume >= 0
    && candle.low <= Math.min(candle.open, candle.close)
    && candle.high >= Math.max(candle.open, candle.close)
    && candle.low <= candle.high;
}

/**
 * Evaluates a long opening-range breakout from already-authorized market data.
 *
 * The function is intentionally pure and analysis-only. It never fetches data,
 * calls a broker, or authorizes an order. A breakout is considered only on the
 * latest fully closed, contiguous candle after the opening range.
 */
export function evaluateOpeningRangeBreakout(input: OpeningRangeBreakoutInput): OpeningRangeBreakoutResult {
  const openingRangeBars = input.openingRangeBars ?? 3;
  const minVolumeRatio = input.minVolumeRatio ?? 0;
  const finiteConfig = [
    input.sessionStartMs,
    input.asOfMs,
    input.barIntervalMs,
    openingRangeBars,
    minVolumeRatio,
    input.maxCompletedCandleAgeMs,
  ].every(Number.isFinite);

  if (!finiteConfig
    || input.sessionStartMs < 0
    || input.asOfMs < input.sessionStartMs
    || !Number.isInteger(input.barIntervalMs)
    || input.barIntervalMs <= 0
    || !Number.isInteger(openingRangeBars)
    || openingRangeBars <= 0
    || minVolumeRatio < 0
    || input.maxCompletedCandleAgeMs < 0) {
    return result(input, 'unavailable', 'invalid_configuration');
  }

  if (input.marketState === 'connection_error') {
    return result(input, 'unavailable', 'market_connection_error');
  }
  if (input.marketState === 'unknown') {
    return result(input, 'unavailable', 'market_state_unknown');
  }

  const sessionCandles = input.candles
    .filter(candle => candle.timestamp >= input.sessionStartMs && candle.timestamp < input.asOfMs)
    .toSorted((left, right) => left.timestamp - right.timestamp);

  if (sessionCandles.some(candle => !isValidCandle(candle))) {
    return result(input, 'unavailable', 'invalid_candle');
  }
  if (sessionCandles.some(candle => (candle.timestamp - input.sessionStartMs) % input.barIntervalMs !== 0)) {
    return result(input, 'unavailable', 'misaligned_candle');
  }
  if (sessionCandles.some((candle, index) => index > 0 && candle.timestamp === sessionCandles[index - 1]!.timestamp)) {
    return result(input, 'unavailable', 'duplicate_candle');
  }

  const completedCandles = sessionCandles.filter(candle => candle.timestamp + input.barIntervalMs <= input.asOfMs);
  for (let index = 0; index < completedCandles.length; index += 1) {
    if (completedCandles[index]!.timestamp !== input.sessionStartMs + index * input.barIntervalMs) {
      return result(input, 'unavailable', 'missing_candle');
    }
  }

  if (completedCandles.length < openingRangeBars) {
    return result(input, 'forming', 'opening_range_forming');
  }

  const rangeCandles = completedCandles.slice(0, openingRangeBars);
  const openingRange = {
    high: Math.max(...rangeCandles.map(candle => candle.high)),
    low: Math.min(...rangeCandles.map(candle => candle.low)),
    bars: openingRangeBars,
  };
  const confirmation = completedCandles.at(-1)!;

  if (completedCandles.length === openingRangeBars) {
    return result(input, 'forming', 'confirmation_candle_forming', openingRange);
  }
  if (input.marketState === 'closed') {
    return result(input, 'market_closed', 'market_closed', openingRange, confirmation.timestamp);
  }
  if (input.asOfMs - (confirmation.timestamp + input.barIntervalMs) > input.maxCompletedCandleAgeMs) {
    return result(input, 'unavailable', 'stale_market_data', openingRange, confirmation.timestamp);
  }

  const averageOpeningVolume = rangeCandles.reduce((sum, candle) => sum + candle.volume, 0) / openingRangeBars;
  const volumeRatio = averageOpeningVolume > 0 ? confirmation.volume / averageOpeningVolume : null;
  if (confirmation.close <= openingRange.high) {
    return result(input, 'waiting', 'breakout_not_confirmed', openingRange, confirmation.timestamp, volumeRatio);
  }
  if (minVolumeRatio > 0 && (volumeRatio === null || volumeRatio < minVolumeRatio)) {
    return result(input, 'waiting', 'volume_confirmation_missing', openingRange, confirmation.timestamp, volumeRatio);
  }

  return result(input, 'triggered', 'closed_candle_breakout', openingRange, confirmation.timestamp, volumeRatio);
}
