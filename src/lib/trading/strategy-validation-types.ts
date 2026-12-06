import type { BacktestResult, BacktestTrade } from '@/types/trading-backtest';

export type ResearchPhase = 'research' | 'simulation' | 'validation';
export type ValidationSplit = 'in_sample' | 'out_of_sample' | 'walk_forward';

export interface CostModel {
  fee_rate: number;
  commission_per_trade: number;
  spread_bps: number;
  slippage_bps: number;
  liquidity_impact_bps: number;
  funding_bps_per_period: number;
  funding_period_ms: number;
}
export interface OpportunityFrequency { min_bars_between_entries: number; max_entries_per_1000_bars: number | null }
export interface StressScenario { id: string; cost_multiplier: number; pnl_shock_pct: number; liquidity_impact_multiplier: number }

export interface ValidationRun {
  run_id: string;
  strategy_id: string;
  strategy_family: string;
  market: string;
  split: ValidationSplit;
  window_id: string;
  parameters: Record<string, string | number | boolean | null>;
  benchmark_return_pct: number;
  result: BacktestResult;
}

export interface StrategyValidationInput {
  schema_version: 1;
  seed: number;
  phase: ResearchPhase | string;
  created_at: string;
  opportunity_frequency: OpportunityFrequency;
  costs: CostModel;
  stress_scenarios: StressScenario[];
  runs: ValidationRun[];
  max_runs: number;
}

export interface AdjustedTrade extends BacktestTrade {
  gross_pnl: number;
  fee_cost: number;
  commission_cost: number;
  spread_cost: number;
  slippage_cost: number;
  liquidity_cost: number;
  funding_cost: number;
  net_pnl: number;
}

export interface RunMetrics {
  run_id: string;
  strategy_id: string;
  strategy_family: string;
  market: string;
  split: ValidationSplit;
  window_id: string;
  parameters: ValidationRun['parameters'];
  trades: number;
  net_pnl: number;
  return_pct: number;
  benchmark_return_pct: number;
  excess_return_pct: number;
  max_drawdown_pct: number;
  exposure_pct: number;
  win_rate_pct: number | null;
  adjusted_trades: AdjustedTrade[];
}

export interface StrategyValidationReport {
  schema_version: 1;
  report_id: string;
  created_at: string;
  phase: ResearchPhase;
  disclaimer: 'historical_simulation_does_not_guarantee_future_returns';
  separation: { real_execution: false; accepts_orders: false; accepts_credentials: false };
  assumptions: { gross_input_required: true; deterministic_seed: number; costs: CostModel; opportunity_frequency: OpportunityFrequency };
  runs: RunMetrics[];
  comparison: Array<{ strategy_id: string; out_of_sample_return_pct: number; excess_return_pct: number; max_drawdown_pct: number; markets: number }>;
  walk_forward: Array<{ strategy_id: string; windows: number; mean_return_pct: number; positive_windows_pct: number }>;
  stress_tests: Array<{ scenario_id: string; strategy_id: string; stressed_return_pct: number; stressed_max_drawdown_pct: number }>;
  correlations: Record<string, Record<string, number | null>>;
  sensitivity: Array<{ strategy_family: string; variants: number; return_range_pct: number; unstable: boolean }>;
  overfitting: Array<{
    strategy_id: string;
    in_sample_return_pct: number | null;
    out_of_sample_return_pct: number | null;
    degradation_pct: number | null;
    suspected: boolean;
  }>;
  performance_drift: Array<{
    strategy_id: string;
    early_return_pct: number | null;
    late_return_pct: number | null;
    drift_pct: number | null;
    deteriorating: boolean;
  }>;
  journal: Array<{ run_id: string; input_fingerprint: string; outcome: 'completed' }>;
  warnings: string[];
}
