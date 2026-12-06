// =============================================================================
// MIDAS — Pre-Trade Simulation
// Validates data quality, slippage, shield, and exchange before execution
// =============================================================================

import type { CoordinatorDecision } from '@/lib/agents/types';
import { createServiceClient } from '@/lib/supabase/server';
import { RiskManager, type UserProfile, type OpenPosition, type TradeHistory } from './risk-manager';
import { fetchKlines } from '@/lib/exchange/kraken-public';
import { validatePaperDecision, hasUsableCrashHistory, paperPositionSize } from './paper-validation';
import { estimatePaperExecution, openPaperStopLoss, paperSlippagePct, type PaperRiskExposure } from './paper-risk';
import { checkKillSwitch, checkDecisionLatency, checkPriceStaleness } from './execution-gates';

export interface SimulationResult {
  passed: boolean;
  quote_amount?: number;
  reasons: string[];
  estimated_slippage_pct: number;
  data_quality_score: number;
  shield_passed: boolean;
  exchange_ready: boolean;
}

export async function simulate(
  decision: CoordinatorDecision,
  userId: string,
  requestedQuoteAmount?: number,
): Promise<SimulationResult> {
  const reasons: string[] = [];
  let quoteAmount: number | undefined;
  let estimatedSlippage = 0;
  let dataQualityScore = 100;
  let shieldPassed = true;
  let exchangeReady = true;

  const invalid = validatePaperDecision(decision);
  if (invalid.length) return { passed: false, reasons: invalid, estimated_slippage_pct: 0,
    data_quality_score: 0, shield_passed: false, exchange_ready: false };

  // 0. Kill-switch global — fail-closed : indisponible ou activé = aucune
  //    exécution. Un opérateur super_admin peut stopper tout MIDAS d'un
  //    coup via la RPC set_kill_switch (migration 011), lu ici en premier
  //    pour qu'aucune autre vérification ne masque un arrêt d'urgence.
  const killSwitchClient = createServiceClient();
  const { data: systemSettings, error: systemSettingsError } = await killSwitchClient
    .from('system_settings')
    .select('trading_halted, halted_reason')
    .eq('id', 1)
    .single();

  const killSwitchCheck = checkKillSwitch(systemSettingsError ? null : systemSettings);
  if (!killSwitchCheck.passed) {
    return {
      passed: false,
      reasons: [killSwitchCheck.reason],
      estimated_slippage_pct: 0,
      data_quality_score: 0,
      shield_passed: false,
      exchange_ready: false,
    };
  }

  // 0.a Invariants structurels de la décision (NaN/Infinity/hors-bornes) —
  //     uniquement pour une décision actionnable ('hold' reste géré au
  //     step 6 comme avant, pas un rejet "invalide"). Échoue avant de poser
  //     un slot d'idempotence ou de faire tout appel DB pour une décision
  //     structurellement corrompue (agent en panne, NaN propagé...).
  if (decision.action !== 'hold' && (
        ![decision.entry_price, decision.stop_loss, decision.take_profit, decision.confidence,
          decision.position_size_pct, decision.composite_score, decision.risk_reward_ratio].every(Number.isFinite) ||
        decision.entry_price <= 0 || decision.position_size_pct <= 0 || decision.position_size_pct > 100)) {
    return { passed: false, reasons: ['Invalid trade decision'], estimated_slippage_pct: 0,
      data_quality_score: 0, shield_passed: false, exchange_ready: false };
  }

  // 0.b Latence décision→exécution — seulement pertinente pour une décision
  //     actionnable (hold est rejeté plus bas de toute façon). L'idempotence
  //     (anti double-soumission) est gérée par executeTrade() dans
  //     trade-executor.ts, qui enveloppe simulate() ET l'exécution paper —
  //     un échec après un simulate() réussi doit aussi libérer le slot.
  if (decision.action !== 'hold') {
    const latencyCheck = checkDecisionLatency(decision.created_at, Date.now());
    if (!latencyCheck.passed) reasons.push(latencyCheck.reason);
  }

  // 1. Check data quality
  const dataCheck = checkDataQuality(decision);
  if (!dataCheck.passed) {
    reasons.push(...dataCheck.reasons);
    dataQualityScore = dataCheck.score;
  } else {
    dataQualityScore = dataCheck.score;
  }

  // 2. Estimate slippage
  estimatedSlippage = estimateSlippage(decision);
  if (estimatedSlippage > 1.0) {
    reasons.push(`Estimated slippage ${estimatedSlippage.toFixed(2)}% exceeds 1% threshold`);
  }

  // 3. Shield levels check
  const supabase = createServiceClient();

  const { data: profileData, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  const { data: tradingSettings, error: settingsError } = await supabase
    .from('trading_settings')
    .select('*')
    .eq('user_id', userId)
    .single();

  if (profileError || !profileData || settingsError || !tradingSettings) {
    reasons.push('Profile or trading settings unavailable');
    shieldPassed = false;
  } else {
    const userProfile: UserProfile = {
      id: userId,
      plan: profileData.plan ?? 'free',
      daily_loss_limit_usd: tradingSettings?.daily_loss_limit_usd ?? 100,
      weekly_loss_limit_usd: tradingSettings?.weekly_loss_limit_usd ?? 500,
      monthly_loss_limit_usd: tradingSettings?.monthly_loss_limit_usd ?? 2000,
      max_position_size_pct: tradingSettings?.max_position_size_pct ?? 2,
      max_concurrent_positions: tradingSettings?.max_concurrent_positions ?? 5,
      capital_usd: Number(tradingSettings.paper_capital),
    };

    quoteAmount = requestedQuoteAmount ?? userProfile.capital_usd * decision.position_size_pct / 100;
    const effectiveDecision = { ...decision, position_size_pct: quoteAmount / userProfile.capital_usd * 100 };
    if (!Number.isFinite(quoteAmount) || quoteAmount <= 0 ||
        !Number.isFinite(userProfile.capital_usd) || userProfile.capital_usd <= 0 ||
        !Number.isFinite(effectiveDecision.position_size_pct) ||
        ![userProfile.daily_loss_limit_usd, userProfile.weekly_loss_limit_usd, userProfile.monthly_loss_limit_usd].every(v => Number.isFinite(v) && v >= 0) ||
        ![userProfile.max_position_size_pct, userProfile.max_concurrent_positions].every(v => Number.isFinite(v) && v > 0)) {
      reasons.push('Invalid paper capital or quote amount');
      shieldPassed = false;
    }

    const { data: positionsData, error: positionsError, count: positionsCount } = await supabase
      .from('trades')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .eq('status', 'open');

    const openPositions: OpenPosition[] = (Array.isArray(positionsData) ? positionsData : []).map((p) => ({
      id: p.id as string,
      symbol: (p.pair ?? p.symbol) as string,
      side: p.side as 'buy' | 'sell',
      entry_price: Number(p.entry_price),
      current_price: Number(p.current_price ?? p.entry_price),
      quantity: Number(p.quantity),
      quote_amount: Number(p.quote_amount),
      stop_loss: Number(p.stop_loss),
      fees: Number(p.fees ?? 0),
      unrealized_pnl: Number(p.unrealized_pnl ?? 0),
      leverage: Number(p.leverage ?? 1),
      allocation_pct: userProfile.capital_usd > 0
        ? (Number(p.quote_amount ?? 0) / userProfile.capital_usd) * 100
        : 0,
      opened_at: new Date(p.created_at as string).getTime(),
    }));

    const { data: historyData, error: historyError, count: historyCount } = await supabase
      .from('trades')
      .select('pnl, fees, pnl_basis, closed_at, created_at', { count: 'exact' })
      .eq('user_id', userId)
      .eq('status', 'closed')
      .eq('is_paper_trade', true)
      .order('closed_at', { ascending: false })
      .gte('closed_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())
      .limit(5000);

    const recentTrades: TradeHistory[] = (Array.isArray(historyData) ? historyData : [])
      .filter((t) => t.closed_at)
      .map((t) => ({
        pnl: t.pnl_basis === 'gross' ? Number(t.pnl) - Number(t.fees) : Number(t.pnl),
        closed_at: new Date(t.closed_at as string).getTime(),
      }));

    if (positionsError || !Array.isArray(positionsData) || historyError || !Array.isArray(historyData) || historyCount !== historyData.length || positionsCount !== positionsData.length ||
        recentTrades.length !== historyData.length ||
        historyData.some(t => t.pnl == null || t.pnl === '' || t.fees == null || t.fees === '' ||
          !Number.isFinite(Number(t.fees)) || Number(t.fees) < 0 || !['gross','net'].includes(t.pnl_basis) ||
          !Number.isFinite(Date.parse(t.created_at)) || Date.parse(t.closed_at) < Date.parse(t.created_at) || Date.parse(t.closed_at) > Date.now()) ||
        positionsData.some(p => p.quote_amount == null || Number(p.quote_amount) <= 0 || Number(p.quantity) <= 0) ||
        recentTrades.some(t => !Number.isFinite(t.pnl) || !Number.isFinite(t.closed_at)) ||
        openPositions.some(p => ![p.entry_price, p.quantity, p.allocation_pct, p.opened_at].every(Number.isFinite))) {
      reasons.push('Position or loss history unavailable or incomplete');
      shieldPassed = false;
    }

    // Fetch BTC klines for crash protection — fail closed if network error
    // (un throw non rattrapé ici ferait planter toute la simulation au lieu
    // de simplement refuser le trade).
    let btcPriceHistory: { timestamp: number; price: number }[] = [];
    try {
      const btcCandles = await fetchKlines('BTC/USDT', '1m', 61);
      if (!hasUsableCrashHistory(btcCandles)) {
        shieldPassed = false;
        reasons.push('BTC crash-protection data unavailable');
      } else {
        const lastCandle = btcCandles[btcCandles.length - 1];
        const stalenessCheck = checkPriceStaleness(lastCandle.timestamp, Date.now());
        if (!stalenessCheck.passed) {
          shieldPassed = false;
          reasons.push(stalenessCheck.reason);
        }
      }
      btcPriceHistory = btcCandles.map((candle) => ({ timestamp: candle.timestamp, price: candle.close }));
    } catch (err) {
      shieldPassed = false;
      reasons.push(`BTC crash-protection fetch failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    const riskManager = new RiskManager(undefined, recentTrades, btcPriceHistory);
    if (shieldPassed) {
      try {
        const size = paperPositionSize(userProfile.capital_usd, decision.position_size_pct, requestedQuoteAmount);
        quoteAmount = size.quoteAmount;
        const execution = estimatePaperExecution(decision, size.quoteAmount);
        const checkedDecision = {
          ...effectiveDecision,
          position_size_pct: size.percentage,
          entry_price: execution.entryPrice,
          risk_reward_ratio: Math.min(decision.risk_reward_ratio, execution.riskRewardRatio),
        };
        const paperExposure: PaperRiskExposure = {
          newPositionLoss: execution.stopLoss,
          openPositionsLoss: openPaperStopLoss(openPositions),
        };
        const shieldResult = riskManager.checkAllLevels(checkedDecision, userProfile, openPositions, paperExposure);
        if (!shieldResult.passed) {
          shieldPassed = false;
          reasons.push(...shieldResult.failures);
        }
      } catch (error) {
        shieldPassed = false;
        reasons.push(error instanceof Error ? error.message : 'Paper exposure unavailable');
      }
    }
  }

  // Paper simulation has no exchange credential dependency. This flag means
  // the educational path is available, never that an exchange is connected.
  exchangeReady = true;

  // 5. Confidence threshold
  if (decision.confidence < 0.5) {
    reasons.push(`Confidence ${(decision.confidence * 100).toFixed(1)}% is below 50% minimum for execution`);
  }

  // 6. Validate action coherence
  if (decision.action === 'hold') {
    reasons.push('Decision action is "hold" — nothing to execute');
  }

  return {
    passed: reasons.length === 0,
    quote_amount: quoteAmount,
    reasons,
    estimated_slippage_pct: estimatedSlippage,
    data_quality_score: dataQualityScore,
    shield_passed: shieldPassed,
    exchange_ready: exchangeReady,
  };
}

export function checkDataQuality(decision: CoordinatorDecision): {
  passed: boolean;
  reasons: string[];
  score: number;
} {
  const reasons: string[] = [];
  let score = 100;

  if (!decision.pair || decision.pair.length === 0) {
    reasons.push('Missing trading pair');
    score -= 50;
  }

  if (decision.entry_price <= 0) {
    reasons.push('Invalid entry price (must be > 0)');
    score -= 30;
  }

  if (decision.action !== 'hold' && decision.stop_loss === 0) {
    reasons.push('Stop loss is zero');
    score -= 20;
  }

  if (decision.strategy !== 'manual' && (!Array.isArray(decision.agent_results) || decision.agent_results.length === 0)) {
    reasons.push('No agent results available — insufficient data');
    score -= 25;
  }

  if (decision.strategy !== 'manual' && decision.composite_score === 0) {
    reasons.push('Composite score is zero — suspicious');
    score -= 15;
  }

  score = Math.max(0, score);

  return {
    passed: score >= 60,
    reasons,
    score,
  };
}

export function estimateSlippage(decision: CoordinatorDecision): number {
  // Same tiers as the paper SQL engine and paperSlippagePct.
  if (!decision || typeof decision.pair !== 'string') return 0.10;
  return paperSlippagePct(decision.pair.trim().toUpperCase());
}
