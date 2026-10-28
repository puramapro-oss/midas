import type { Candle, Timeframe } from '@/types/trading';
import type { BacktestResult } from '@/types/trading-backtest';
import type {
  CostModel,
  OpportunityFrequency,
  StressScenario,
  StrategyValidationInput,
  ValidationSplit,
} from './strategy-validation-types.ts';

export type ResearchDirection = 'buy' | 'sell' | 'hold';

export interface MarketResearchSeries {
  market: string;
  candles: Candle[];
  assumed_spread_bps: number;
  data_delay_bars: number;
  execution_constraints: {
    min_quantity: number;
    quantity_step: number;
    price_tick: number;
  };
  universe: {
    selection: 'point_in_time';
    snapshot_at: number;
    membership_start: number;
    membership_end: number | null;
  };
}

export interface StrategyParameterSet {
  id: string;
  fast_period: number;
  slow_period: number;
  rsi_period: number;
  atr_period: number;
  zscore_period: number;
  zscore_entry: number;
  trend_weight: number;
  reversion_weight: number;
}

export interface MarketFilterConfig {
  volume_lookback: number;
  min_average_quote_volume: number;
  max_spread_bps: number;
  max_volatility_pct: number;
}

export interface ResearchSizingConfig {
  risk_per_trade_pct: number;
  atr_stop_multiple: number;
  atr_take_profit_multiple: number;
  max_market_allocation_pct: number;
  max_gross_exposure_pct: number;
  min_notional: number;
}

export interface DiversificationConfig {
  correlation_lookback: number;
  max_absolute_correlation: number;
  max_simultaneous_markets: number;
  minimum_consensus: number;
}

export interface ChronologicalResearchConfig {
  schema_version: 1;
  seed: number;
  created_at: string;
  phase: 'research' | 'simulation' | 'validation';
  timeframe: Timeframe;
  initial_capital: number;
  in_sample_fraction: number;
  embargo_bars: number;
  additional_execution_latency_bars: number;
  max_data_delay_bars: number;
  walk_forward_train_bars: number;
  walk_forward_test_bars: number;
  max_walk_forward_windows: number;
  parameters: StrategyParameterSet[];
  market_filter: MarketFilterConfig;
  sizing: ResearchSizingConfig;
  diversification: DiversificationConfig;
  opportunity_frequency: OpportunityFrequency;
  costs: CostModel;
  stress_scenarios: StressScenario[];
  max_runs: number;
}

export interface ResearchIndicators {
  close: number;
  sma_fast: number;
  sma_slow: number;
  ema_fast: number;
  rsi: number;
  atr: number;
  zscore: number;
  volatility_pct: number;
  average_quote_volume: number;
}

export interface SignalCandidate {
  source: 'trend' | 'mean_reversion';
  direction: Exclude<ResearchDirection, 'hold'>;
  confidence: number;
  weight: number;
}

export interface ArbitratedSignal {
  direction: ResearchDirection;
  confidence: number;
  score: number;
  sources: SignalCandidate['source'][];
  reason: string;
}

export interface MarketFilterResult {
  accepted: boolean;
  reasons: string[];
}

export interface DiversificationCandidate {
  market: string;
  signal: ArbitratedSignal;
  returns: number[];
}

export interface DiversificationDecision {
  accepted: DiversificationCandidate[];
  rejected: Array<{ market: string; reason: string }>;
}

export interface ChronologyProof {
  run_id: string;
  market: string;
  source_max_timestamp: number;
  signal_at: number;
  executed_at: number;
  exited_at: number;
  future_observations_used: false;
}

export interface WalkForwardSelection {
  window_id: string;
  training_start: number;
  training_end: number;
  embargo_start: number;
  embargo_end: number;
  test_start: number;
  test_end: number;
  selected_parameter_id: string;
  training_gross_pnl: number;
  training_net_pnl: number;
}

export interface ChronologicalResearchStudy {
  validation_input: StrategyValidationInput;
  chronology: ChronologyProof[];
  walk_forward_selections: WalkForwardSelection[];
  final_selection: { parameter_id: string; validation_net_pnl: number; final_test_start: number };
  baselines: Array<{ run_id: string; buy_and_hold_return_pct: number; cash_return_pct: 0 }>;
  robustness: {
    markets: number;
    parameter_variants: number;
    walk_forward_windows: number;
    suspected_overfit_strategy_ids: string[];
    unstable_strategy_families: string[];
    oos_strategies_beating_buy_and_hold: string[];
    verdict: 'pass' | 'caution';
  };
  filter_rejections: Record<string, number>;
  diversification_rejections: Record<string, number>;
}

export interface ResearchRunResult {
  split: ValidationSplit;
  window_id: string;
  parameter_id: string;
  results: Map<string, BacktestResult>;
  chronology: ChronologyProof[];
  filter_rejections: Record<string, number>;
  diversification_rejections: Record<string, number>;
}
