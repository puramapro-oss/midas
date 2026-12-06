export const BACKTEST_STRATEGIES = ['momentum', 'mean_reversion', 'grid', 'scalping', 'swing', 'dca', 'smart_entry'] as const;
export const BACKTEST_TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;
export const backtestWarmup = (strategy: string) => ['swing', 'smart_entry'].includes(strategy) ? 200 : 50;

/** Advisory only: never schedule/retry a POST here. Omit an unrepresentable
 * delay instead of clamping it and implying the provider permits an early retry. */
export function boundedBacktestRetryAfter(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 2_147_483_647
    ? Math.ceil(value) : undefined;
}
