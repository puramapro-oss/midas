// =============================================================================
// MIDAS — FundedNext connector: prop-firm rules engine
// FundedNext accounts are MT4/MT5 accounts bound to a funding programme —
// every order must clear the programme's risk rules *before* reaching the
// (paper) order engine, independently of broker-side validation.
// =============================================================================

import { PropFirmRuleViolationError } from '../errors.ts';
import type { FundedNextProgramPhase } from '../credentials.ts';

export interface ProgramRules {
  profitTargetPct: number;
  maxDailyLossPct: number;
  maxTotalDrawdownPct: number;
  minTradingDays: number;
}

export const FUNDEDNEXT_PROGRAM_RULES: Record<FundedNextProgramPhase, ProgramRules> = {
  evaluation: { profitTargetPct: 8, maxDailyLossPct: 5, maxTotalDrawdownPct: 10, minTradingDays: 5 },
  verification: { profitTargetPct: 5, maxDailyLossPct: 5, maxTotalDrawdownPct: 10, minTradingDays: 5 },
  funded: { profitTargetPct: 0, maxDailyLossPct: 5, maxTotalDrawdownPct: 10, minTradingDays: 0 },
};

export interface AccountRiskState {
  startOfDayEquity: number;
  initialBalance: number;
  /** Current realized equity — a breach halts trading immediately, same as the real programme. */
  currentEquity: number;
  tradingDaysCompleted: number;
}

export interface RuleEvaluation {
  allowed: boolean;
  rule: string | null;
  reason: string | null;
}

export function evaluatePreTrade(phase: FundedNextProgramPhase, state: AccountRiskState): RuleEvaluation {
  const rules = FUNDEDNEXT_PROGRAM_RULES[phase];

  const dailyLossPct = ((state.startOfDayEquity - state.currentEquity) / state.startOfDayEquity) * 100;
  if (dailyLossPct > rules.maxDailyLossPct) {
    return { allowed: false, rule: 'maxDailyLossPct', reason: `Perte journalière ${dailyLossPct.toFixed(2)}% > limite ${rules.maxDailyLossPct}%` };
  }

  const totalDrawdownPct = ((state.initialBalance - state.currentEquity) / state.initialBalance) * 100;
  if (totalDrawdownPct > rules.maxTotalDrawdownPct) {
    return { allowed: false, rule: 'maxTotalDrawdownPct', reason: `Drawdown total ${totalDrawdownPct.toFixed(2)}% > limite ${rules.maxTotalDrawdownPct}%` };
  }

  return { allowed: true, rule: null, reason: null };
}

export function assertPreTrade(phase: FundedNextProgramPhase, state: AccountRiskState): void {
  const evaluation = evaluatePreTrade(phase, state);
  if (!evaluation.allowed) {
    throw new PropFirmRuleViolationError(evaluation.rule ?? 'unknown', evaluation.reason ?? 'Règle programme FundedNext violée');
  }
}
