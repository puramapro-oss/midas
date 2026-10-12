// =============================================================================
// MIDAS — Risk Agent (MIDAS SHIELD)
// 9 niveaux de verification de risque avant approbation d'un trade
// =============================================================================

import type { AgentResult, MarketRegime } from '@/lib/agents/types';
import { detectManipulation } from '@/lib/analysis/manipulation-detector';
import type { ShieldCheck, RiskData, RiskParams } from '@/lib/types/risk';
import {
  MAX_DAILY_TRADES,
  MAX_OPEN_POSITIONS,
  MAX_DRAWDOWN_PCT,
  MAX_DAILY_DRAWDOWN_PCT,
  MAX_WEEKLY_DRAWDOWN_PCT,
  MAX_POSITION_SIZE_PCT,
  MIN_RISK_REWARD_RATIO,
  MAX_SPREAD_PCT,
  MIN_CONFIDENCE,
  MIN_COMPOSITE_SCORE,
  MAX_CORRELATION,
  REGIME_POSITION_LIMITS,
  REGIME_LEVERAGE_LIMITS,
} from '@/lib/constants/risk';

// --- Shield Checks ---

function checkLevel1_DrawdownLimit(params: RiskParams): ShieldCheck {
  const dailyDD = params.daily_drawdown_pct ?? 0;
  const weeklyDD = params.weekly_drawdown_pct ?? 0;
  const totalDD = params.current_drawdown_pct;

  const totalOk = totalDD < MAX_DRAWDOWN_PCT;
  const dailyOk = dailyDD < MAX_DAILY_DRAWDOWN_PCT;
  const weeklyOk = weeklyDD < MAX_WEEKLY_DRAWDOWN_PCT;
  const passed = totalOk && dailyOk && weeklyOk;

  let message: string;
  if (!passed) {
    const reasons: string[] = [];
    if (!dailyOk) reasons.push(`24h ${dailyDD.toFixed(1)}% > ${MAX_DAILY_DRAWDOWN_PCT}%`);
    if (!weeklyOk) reasons.push(`7j ${weeklyDD.toFixed(1)}% > ${MAX_WEEKLY_DRAWDOWN_PCT}%`);
    if (!totalOk) reasons.push(`total ${totalDD.toFixed(1)}% > ${MAX_DRAWDOWN_PCT}%`);
    message = `BLOQUE: drawdown excessif — ${reasons.join(', ')}`;
  } else {
    message = `Drawdown 24h ${dailyDD.toFixed(1)}%/${MAX_DAILY_DRAWDOWN_PCT}% | 7j ${weeklyDD.toFixed(1)}%/${MAX_WEEKLY_DRAWDOWN_PCT}% | total ${totalDD.toFixed(1)}%/${MAX_DRAWDOWN_PCT}%`;
  }

  return {
    level: 1,
    name: 'Drawdown Limit (24h/7j/total)',
    passed,
    severity: 'critical',
    message,
  };
}

function checkLevel2_PositionSize(params: RiskParams): ShieldCheck {
  const maxAllowed = Math.min(
    MAX_POSITION_SIZE_PCT,
    REGIME_POSITION_LIMITS[params.regime]
  );
  const passed = params.position_size_pct <= maxAllowed;
  return {
    level: 2,
    name: 'Position Size',
    passed,
    severity: 'critical',
    message: passed
      ? `Position ${params.position_size_pct.toFixed(1)}% <= max ${maxAllowed.toFixed(1)}% (regime: ${params.regime})`
      : `BLOQUE: Position ${params.position_size_pct.toFixed(1)}% depasse le max ${maxAllowed.toFixed(1)}% pour regime ${params.regime}`,
  };
}

function checkLevel3_RiskReward(params: RiskParams): ShieldCheck {
  const riskAmount = Math.abs(params.entry_price - params.stop_loss);
  const rewardAmount = Math.abs(params.take_profit - params.entry_price);
  const ratio = riskAmount > 0 ? rewardAmount / riskAmount : 0;
  const passed = ratio >= MIN_RISK_REWARD_RATIO;

  return {
    level: 3,
    name: 'Risk/Reward Ratio',
    passed,
    severity: 'high',
    message: passed
      ? `R/R ratio ${ratio.toFixed(2)} >= minimum ${MIN_RISK_REWARD_RATIO}`
      : `R/R ratio ${ratio.toFixed(2)} < minimum ${MIN_RISK_REWARD_RATIO} requis`,
  };
}

function checkLevel4_DailyLimits(params: RiskParams): ShieldCheck {
  const tradesOk = params.daily_trades_count < MAX_DAILY_TRADES;
  const positionsOk = params.open_positions < MAX_OPEN_POSITIONS;
  const passed = tradesOk && positionsOk;

  return {
    level: 4,
    name: 'Daily Limits',
    passed,
    severity: 'high',
    message: passed
      ? `Trades: ${params.daily_trades_count}/${MAX_DAILY_TRADES}, Positions: ${params.open_positions}/${MAX_OPEN_POSITIONS}`
      : `Limite atteinte — Trades: ${params.daily_trades_count}/${MAX_DAILY_TRADES}, Positions: ${params.open_positions}/${MAX_OPEN_POSITIONS}`,
  };
}

function checkLevel5_MarketRegime(params: RiskParams): ShieldCheck {
  const blockedRegimes: MarketRegime[] = ['crash'];
  const cautionRegimes: MarketRegime[] = ['high_volatility', 'strong_bear'];

  if (blockedRegimes.includes(params.regime)) {
    return {
      level: 5,
      name: 'Market Regime',
      passed: false,
      severity: 'critical',
      message: `BLOQUE: Regime ${params.regime} — aucun nouveau trade autorise`,
    };
  }

  if (cautionRegimes.includes(params.regime)) {
    return {
      level: 5,
      name: 'Market Regime',
      passed: true,
      severity: 'medium',
      message: `PRUDENCE: Regime ${params.regime} — position reduite recommandee`,
    };
  }

  return {
    level: 5,
    name: 'Market Regime',
    passed: true,
    severity: 'low',
    message: `Regime ${params.regime} — conditions favorables`,
  };
}

function checkLevel6_Spread(params: RiskParams): ShieldCheck {
  // Estimer le spread a partir des candles recentes
  const recentCandles = params.candles.slice(-5);
  if (recentCandles.length === 0) {
    return {
      level: 6,
      name: 'Spread Check',
      passed: true,
      severity: 'medium',
      message: 'Pas de donnees de spread — check ignore',
    };
  }

  // Approximation: spread = (high - low) / close pour la derniere candle
  const lastCandle = recentCandles[recentCandles.length - 1];
  const spreadPct = ((lastCandle.high - lastCandle.low) / lastCandle.close) * 100;

  // Tolerance plus large pour les candles (3x le max spread normal)
  const passed = spreadPct <= MAX_SPREAD_PCT * 3;

  return {
    level: 6,
    name: 'Spread Check',
    passed,
    severity: 'medium',
    message: passed
      ? `Range derniere bougie ${spreadPct.toFixed(3)}% — acceptable`
      : `Range trop eleve ${spreadPct.toFixed(3)}% — spread potentiellement dangereux`,
  };
}

function checkLevel8_AntiManipulation(params: RiskParams): ShieldCheck {
  if (params.candles.length < 30) {
    return {
      level: 8,
      name: 'Anti-Manipulation',
      passed: true,
      severity: 'medium',
      message: 'Historique insuffisant pour détection manipulation — check ignoré',
    };
  }
  const detection = detectManipulation(params.candles);
  const passed = detection.overall_risk !== 'likely_manipulated';
  return {
    level: 8,
    name: 'Anti-Manipulation',
    passed,
    severity: 'critical',
    message: passed
      ? `Manipulation: ${detection.overall_risk} | wash ${(detection.wash_trading_risk * 100).toFixed(0)}% | pump ${(detection.pump_dump_risk * 100).toFixed(0)}%`
      : `BLOQUE: marché probablement manipulé — ${detection.recommendation}`,
  };
}

function checkLevel9_CorrelationVeto(params: RiskParams): ShieldCheck {
  const corr = params.max_correlation_with_open_positions;
  if (typeof corr !== 'number') {
    return {
      level: 9,
      name: 'Correlation Veto',
      passed: true,
      severity: 'medium',
      message: 'Pas de données de corrélation — check ignoré',
    };
  }
  const passed = corr < MAX_CORRELATION;
  return {
    level: 9,
    name: 'Correlation Veto',
    passed,
    severity: 'high',
    message: passed
      ? `Corrélation max ${(corr * 100).toFixed(0)}% < seuil ${MAX_CORRELATION * 100}%`
      : `BLOQUE: trade corrélé à ${(corr * 100).toFixed(0)}% à une position ouverte (seuil ${MAX_CORRELATION * 100}%)`,
  };
}

function checkLevel7_SignalQuality(params: RiskParams): ShieldCheck {
  const scoreOk = Math.abs(params.composite_score) >= MIN_COMPOSITE_SCORE;
  const confidenceOk = params.confidence >= MIN_CONFIDENCE;
  const passed = scoreOk && confidenceOk;

  return {
    level: 7,
    name: 'Signal Quality',
    passed,
    severity: 'high',
    message: passed
      ? `Score: ${params.composite_score.toFixed(3)} (min: ${MIN_COMPOSITE_SCORE}), Confidence: ${(params.confidence * 100).toFixed(0)}% (min: ${MIN_CONFIDENCE * 100}%)`
      : `Signal insuffisant — Score: ${params.composite_score.toFixed(3)}, Confidence: ${(params.confidence * 100).toFixed(0)}%`,
  };
}

// --- Main Agent Function ---

/**
 * Execute les 9 niveaux de verification du MIDAS SHIELD.
 * Retourne un AgentResult avec l'approbation ou le refus du trade.
 */
export async function analyzeRisk(params: RiskParams): Promise<AgentResult> {
  // Reject malformed evidence before any ratio or threshold calculation. The
  // optional fields retain their existing contract; present values must be valid.
  const positive = [params.entry_price, params.stop_loss, params.take_profit, params.position_size_pct, params.account_balance];
  const nonnegative = [params.current_drawdown_pct, params.daily_drawdown_pct ?? 0, params.weekly_drawdown_pct ?? 0];
  const directional = params.action === 'buy'
    ? params.stop_loss < params.entry_price && params.take_profit > params.entry_price
    : params.action === 'sell' && params.stop_loss > params.entry_price && params.take_profit < params.entry_price;
  const invalid = !directional || positive.some(v => !Number.isFinite(v) || v <= 0) ||
    nonnegative.some(v => !Number.isFinite(v) || v < 0) ||
    [params.open_positions, params.daily_trades_count].some(v => !Number.isSafeInteger(v) || v < 0) ||
    !Object.hasOwn(REGIME_POSITION_LIMITS, params.regime) ||
    !Number.isFinite(params.confidence) || params.confidence < 0 || params.confidence > 1 ||
    !Number.isFinite(params.composite_score) || Math.abs(params.composite_score) > 1 ||
    (params.max_correlation_with_open_positions !== undefined &&
      (!Number.isFinite(params.max_correlation_with_open_positions) || Math.abs(params.max_correlation_with_open_positions) > 1)) ||
    !Array.isArray(params.candles) || params.candles.length === 0 || params.candles.some((c, i) =>
      !Number.isFinite(c.timestamp) || ![c.open, c.high, c.low, c.close].every(v => Number.isFinite(v) && v > 0) ||
      !Number.isFinite(c.volume) || c.volume < 0 || c.high < Math.max(c.open, c.close, c.low) ||
      c.low > Math.min(c.open, c.close) || (i > 0 && c.timestamp <= params.candles[i - 1].timestamp));
  if (invalid) {
    const data: RiskData = {
      approved: false, checks: [{ level: 1, name: 'Input evidence', passed: false, severity: 'critical', message: 'Invalid or missing risk evidence' }],
      passed_count: 0, failed_count: 1, critical_failures: 1,
      max_position_size_pct: 0, suggested_leverage: 0, risk_level: 'extreme', drawdown_limit_pct: 0,
    };
    return { agent_name: 'risk', signal: 'bearish', score: -1, confidence: 0,
      reasoning: 'MIDAS SHIELD — REFUSE: invalid or missing risk evidence; risk not computed',
      data: data as unknown as Record<string, unknown>, timestamp: new Date() };
  }
  const checks: ShieldCheck[] = [
    checkLevel1_DrawdownLimit(params),
    checkLevel2_PositionSize(params),
    checkLevel3_RiskReward(params),
    checkLevel4_DailyLimits(params),
    checkLevel5_MarketRegime(params),
    checkLevel6_Spread(params),
    checkLevel7_SignalQuality(params),
    checkLevel8_AntiManipulation(params),
    checkLevel9_CorrelationVeto(params),
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const failedCount = checks.filter((c) => !c.passed).length;
  const criticalFailures = checks.filter((c) => !c.passed && c.severity === 'critical').length;

  // Approved = no critical failures AND at most 1 non-critical failure
  const approved = criticalFailures === 0 && failedCount <= 1;

  // Calculate max position size based on regime and drawdown
  const regimeLimit = REGIME_POSITION_LIMITS[params.regime];
  const drawdownFactor = Math.max(0, 1 - params.current_drawdown_pct / MAX_DRAWDOWN_PCT);
  const maxPositionSizePct = Math.min(MAX_POSITION_SIZE_PCT, regimeLimit) * drawdownFactor;

  // Suggested leverage
  const suggestedLeverage = REGIME_LEVERAGE_LIMITS[params.regime];

  // Risk level
  let riskLevel: RiskData['risk_level'];
  if (criticalFailures > 0) {
    riskLevel = 'extreme';
  } else if (failedCount >= 2) {
    riskLevel = 'high';
  } else if (failedCount === 1) {
    riskLevel = 'medium';
  } else {
    riskLevel = 'low';
  }

  // Drawdown limit
  const drawdownLimitPct = MAX_DRAWDOWN_PCT - params.current_drawdown_pct;

  // Signal: approved = neutral (not a directional signal), rejected = bearish (blocking)
  const signal: AgentResult['signal'] = approved ? 'neutral' : 'bearish';
  const score = approved ? 0 : -1;
  const confidence = 0.95; // Shield is always confident in its checks

  // Reasoning
  const reasoningParts = [
    `MIDAS SHIELD — ${approved ? 'APPROUVE' : 'REFUSE'} (${passedCount}/${checks.length} checks)`,
    `Niveau risque: ${riskLevel.toUpperCase()} | Position max: ${maxPositionSizePct.toFixed(1)}% | Leverage max: ${suggestedLeverage}x`,
  ];

  for (const check of checks) {
    const icon = check.passed ? 'OK' : 'FAIL';
    reasoningParts.push(`[L${check.level}:${icon}] ${check.name}: ${check.message}`);
  }

  const riskData: RiskData = {
    approved,
    checks,
    passed_count: passedCount,
    failed_count: failedCount,
    critical_failures: criticalFailures,
    max_position_size_pct: maxPositionSizePct,
    suggested_leverage: suggestedLeverage,
    risk_level: riskLevel,
    drawdown_limit_pct: drawdownLimitPct,
  };

  return {
    agent_name: 'risk',
    signal,
    score,
    confidence,
    reasoning: reasoningParts.join('\n'),
    data: riskData as unknown as Record<string, unknown>,
    timestamp: new Date(),
  };
}

export type { RiskParams, RiskData, ShieldCheck };
