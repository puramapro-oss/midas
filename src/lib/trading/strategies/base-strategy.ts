// =============================================================================
// MIDAS — Base Strategy
// Classe abstraite pour toutes les stratégies de trading
// =============================================================================

import type { Candle } from '@/types/trading';

export interface StrategySignal {
  action: 'buy' | 'sell' | 'hold';
  confidence: number;
  entry_price: number;
  stop_loss: number;
  take_profit: number;
  reasoning: string;
}

export interface StrategyConfig {
  pair: string;
  timeframe: string;
  risk_per_trade: number;
  allocated_capital: number;
}

function checkedPeriod(period: number): void {
  if (!Number.isSafeInteger(period) || period < 1) throw new RangeError('Invalid indicator period');
}

function checkedCandle(candle: Candle | undefined): Candle {
  if (!candle || ![candle.open, candle.high, candle.low, candle.close].every(value => Number.isFinite(value) && value > 0) ||
      !Number.isFinite(candle.volume) || candle.volume < 0 ||
      candle.high < Math.max(candle.open, candle.low, candle.close) ||
      candle.low > Math.min(candle.open, candle.high, candle.close)) {
    throw new RangeError('Invalid indicator candle');
  }
  return candle;
}

function finiteIndicator(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('Indicator exceeds numeric limits');
  return value;
}

export abstract class BaseStrategy {
  protected config: StrategyConfig;

  constructor(config: StrategyConfig) { this.config = config; }

  abstract name: string;

  abstract analyze(
    candles: Candle[],
    indicators: Record<string, unknown>
  ): Promise<StrategySignal>;

  protected validateCandle(candle: Candle | undefined): Candle { return checkedCandle(candle); }

  protected protectSignal(signal: StrategySignal): StrategySignal {
    if (signal.action === 'hold') return signal;
    const { entry_price: price, stop_loss: stop, take_profit: target } = signal;
    if ([price, stop, target].every(value => Number.isFinite(value) && value > 0) &&
        (signal.action === 'buy' ? stop < price && price < target : stop > price && price > target)) return signal;
    return { action: 'hold', confidence: 0.2, entry_price: price, stop_loss: 0, take_profit: 0,
      reasoning: 'Invalid stop or target; no executable signal.' };
  }

  protected getLastCandle(candles: Candle[]): Candle {
    const last = candles[candles.length - 1];
    if (!last) {
      throw new Error('No candles available for analysis');
    }
    return checkedCandle(last);
  }

  protected calculateATR(candles: Candle[], period: number = 14): number {
    checkedPeriod(period);
    if (candles.length < period + 1) {
      throw new Error(`Not enough candles for ATR calculation. Need ${period + 1}, got ${candles.length}`);
    }

    const trueRanges: number[] = [];

    for (let i = 1; i <= period; i++) {
      const current = checkedCandle(candles[candles.length - i]);
      const previous = checkedCandle(candles[candles.length - i - 1]);

      const tr = Math.max(
        current.high - current.low,
        Math.abs(current.high - previous.close),
        Math.abs(current.low - previous.close)
      );
      trueRanges.push(tr);
    }

    if (trueRanges.length === 0) return 0;
    return finiteIndicator(trueRanges.reduce((sum, tr) => sum + tr, 0) / trueRanges.length);
  }

  protected calculateEMA(candles: Candle[], period: number, field: 'close' | 'high' | 'low' | 'volume' = 'close'): number[] {
    checkedPeriod(period);
    if (!(['close', 'high', 'low', 'volume'] as const).includes(field)) throw new RangeError('Invalid EMA field');
    if (candles.length < period) {
      throw new Error(`Not enough candles for EMA(${period}). Need ${period}, got ${candles.length}`);
    }

    const values = Array.from(candles, c => checkedCandle(c)[field]);
    const multiplier = 2 / (period + 1);
    const ema: number[] = [];

    let sum = 0;
    for (let i = 0; i < period; i++) {
      sum += values[i]!;
    }
    ema.push(finiteIndicator(sum / period));

    for (let i = period; i < values.length; i++) {
      const value = values[i]!;
      const prev = ema[ema.length - 1]!;
      ema.push(finiteIndicator(value * multiplier + prev * (1 - multiplier)));
    }

    return ema;
  }

  protected calculateRSI(candles: Candle[], period: number = 14): number {
    checkedPeriod(period);
    if (candles.length < period + 1) {
      throw new Error(`Not enough candles for RSI. Need ${period + 1}, got ${candles.length}`);
    }

    let gains = 0;
    let losses = 0;

    for (let i = candles.length - period; i < candles.length; i++) {
      const current = checkedCandle(candles[i]);
      const previous = checkedCandle(candles[i - 1]);

      const change = current.close - previous.close;
      if (change > 0) {
        gains += change;
      } else {
        losses += Math.abs(change);
      }
    }

    const avgGain = finiteIndicator(gains / period);
    const avgLoss = finiteIndicator(losses / period);

    // No gains and no losses carry no directional information.
    if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
    const rs = avgGain / avgLoss;
    return 100 - 100 / (1 + rs);
  }

  protected calculateBollingerBands(candles: Candle[], period: number = 20, stdDevMultiplier: number = 2): {
    upper: number;
    middle: number;
    lower: number;
  } {
    checkedPeriod(period);
    if (!Number.isFinite(stdDevMultiplier) || stdDevMultiplier < 0) throw new RangeError('Invalid Bollinger multiplier');
    if (candles.length < period) {
      throw new Error(`Not enough candles for Bollinger Bands. Need ${period}, got ${candles.length}`);
    }

    const recentCloses = Array.from(candles.slice(-period), c => checkedCandle(c).close);
    const middle = finiteIndicator(recentCloses.reduce((sum, v) => sum + v, 0) / period);

    const squaredDiffs = recentCloses.map((v) => Math.pow(v - middle, 2));
    const variance = squaredDiffs.reduce((sum, v) => sum + v, 0) / period;
    const stdDev = Math.sqrt(variance);

    return {
      upper: finiteIndicator(middle + stdDev * stdDevMultiplier),
      middle,
      lower: finiteIndicator(middle - stdDev * stdDevMultiplier),
    };
  }

  protected calculateAverageVolume(candles: Candle[], period: number = 20): number {
    checkedPeriod(period);
    const recent = candles.slice(-period);
    if (!recent.length) throw new RangeError('No candles available for volume');
    let total = 0;
    for (const candle of recent) total += checkedCandle(candle).volume;
    return finiteIndicator(total / recent.length);
  }

  protected findSwingLow(candles: Candle[], lookback: number = 10): number {
    checkedPeriod(lookback);
    const recent = candles.slice(-lookback);
    if (!recent.length) throw new RangeError('No candles available for swing low');
    let low = Infinity;
    for (const candle of recent) low = Math.min(low, checkedCandle(candle).low);
    return low;
  }

  protected findSwingHigh(candles: Candle[], lookback: number = 10): number {
    checkedPeriod(lookback);
    const recent = candles.slice(-lookback);
    if (!recent.length) throw new RangeError('No candles available for swing high');
    let high = -Infinity;
    for (const candle of recent) high = Math.max(high, checkedCandle(candle).high);
    return high;
  }

  protected calculateFibonacciLevels(high: number, low: number): Record<string, number> {
    if (!Number.isFinite(high) || !Number.isFinite(low) || low <= 0 || high < low) {
      throw new RangeError('Invalid Fibonacci bounds');
    }
    const diff = high - low;
    return {
      '0.0': high,
      '0.236': high - diff * 0.236,
      '0.382': high - diff * 0.382,
      '0.5': high - diff * 0.5,
      '0.618': high - diff * 0.618,
      '0.786': high - diff * 0.786,
      '1.0': low,
    };
  }
}
