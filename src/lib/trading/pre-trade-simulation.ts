// =============================================================================
// MIDAS — Pre-Trade Simulation
// Validates data quality, slippage, shield, and exchange before execution
// =============================================================================

import type { CoordinatorDecision } from '@/lib/agents/types';
import { createServiceClient } from '@/lib/supabase/server';
import { RiskManager, type UserProfile, type OpenPosition, type TradeHistory } from './risk-manager';
import { fetchKlines } from '@/lib/exchange/binance-public';
import { checkIdempotency, clearIdempotency } from './idempotency';
import { checkKillSwitch, checkDecisionLatency, checkPriceStaleness, checkIdempotencyResult } from './execution-gates';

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

  // 0.b Latence décision→exécution et idempotence — seulement pertinents
  //     pour une décision actionnable (hold est rejeté plus bas de toute façon).
  // Si CE call pose un slot fraîchement (pas déjà un doublon) mais que la
  // simulation échoue plus bas pour une autre raison (shield, exchange...),
  // le slot est libéré en fin de fonction : un retry légitime sous 5min ne
  // doit pas être traité comme doublon par un trade qui n'a jamais exécuté.
  let idempotencySlotAction: 'buy' | 'sell' | null = null;
  if (decision.action !== 'hold') {
    const latencyCheck = checkDecisionLatency(decision.created_at, Date.now());
    if (!latencyCheck.passed) reasons.push(latencyCheck.reason);

    let duplicateOrUnknown = true; // incertitude = doublon présumé (fail-closed)
    try {
      duplicateOrUnknown = await checkIdempotency(userId, decision.pair, decision.action);
    } catch {
      duplicateOrUnknown = true;
    }
    if (!duplicateOrUnknown) idempotencySlotAction = decision.action;
    const idempotencyCheck = checkIdempotencyResult(duplicateOrUnknown);
    if (!idempotencyCheck.passed) reasons.push(idempotencyCheck.reason);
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
      capital_usd: Number(tradingSettings.paper_capital ?? tradingSettings.capital_usd),
    };

    quoteAmount = requestedQuoteAmount ?? userProfile.capital_usd * decision.position_size_pct / 100;
    const effectiveDecision = { ...decision, position_size_pct: quoteAmount / userProfile.capital_usd * 100 };
    if (!Number.isFinite(quoteAmount) || quoteAmount <= 0 ||
        !Number.isFinite(userProfile.capital_usd) || userProfile.capital_usd <= 0 ||
        !Number.isFinite(effectiveDecision.position_size_pct) ||
        ![userProfile.daily_loss_limit_usd, userProfile.weekly_loss_limit_usd,
          userProfile.monthly_loss_limit_usd, userProfile.max_position_size_pct,
          userProfile.max_concurrent_positions].every(v => Number.isFinite(v) && v > 0)) {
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
      unrealized_pnl: Number(p.unrealized_pnl ?? 0),
      leverage: Number(p.leverage ?? 1),
      allocation_pct: userProfile.capital_usd > 0
        ? (Number(p.quote_amount ?? 0) / userProfile.capital_usd) * 100
        : 0,
      opened_at: new Date(p.created_at as string).getTime(),
    }));

    const { data: historyData, error: historyError, count: historyCount } = await supabase
      .from('trades')
      .select('pnl, closed_at', { count: 'exact' })
      .eq('user_id', userId)
      .eq('status', 'closed')
      .order('closed_at', { ascending: false })
      .gte('closed_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())
      .limit(5000);

    const recentTrades: TradeHistory[] = (Array.isArray(historyData) ? historyData : [])
      .filter((t) => t.closed_at)
      .map((t) => ({
        pnl: Number(t.pnl ?? 0),
        closed_at: new Date(t.closed_at as string).getTime(),
      }));

    if (positionsError || !Array.isArray(positionsData) || historyError || !Array.isArray(historyData) || historyCount !== historyData.length || positionsCount !== positionsData.length ||
        recentTrades.length !== historyData.length ||
        historyData.some(t => t.pnl == null) ||
        positionsData.some(p => p.quote_amount == null || Number(p.quote_amount) <= 0 || Number(p.quantity) <= 0) ||
        recentTrades.some(t => !Number.isFinite(t.pnl) || !Number.isFinite(t.closed_at)) ||
        openPositions.some(p => ![p.entry_price, p.quantity, p.allocation_pct, p.opened_at].every(Number.isFinite))) {
      reasons.push('Position or loss history unavailable or incomplete');
      shieldPassed = false;
    }

    const btcCandles = await fetchKlines('BTC/USDT', '1m', 61);
    if (btcCandles.length < 2) {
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
    const btcPriceHistory = btcCandles.map((candle) => ({ timestamp: candle.timestamp, price: candle.close }));
    const riskManager = new RiskManager(undefined, recentTrades, btcPriceHistory);
    const shieldResult = riskManager.checkAllLevels(effectiveDecision, userProfile, openPositions);

    if (!shieldResult.passed) {
      shieldPassed = false;
      reasons.push(...shieldResult.failures);
    }
  }

  // 4. Check exchange connection
  const { data: exchangeConn, error: exchangeError } = await supabase
    .from('exchange_connections')
    .select('is_active')
    .eq('user_id', userId)
    .eq('is_active', true)
    .limit(1)
    .single();

  if (exchangeError || !exchangeConn) {
    exchangeReady = false;
    reasons.push('No active exchange connection found');
  }

  // 5. Confidence threshold
  if (decision.confidence < 0.5) {
    reasons.push(`Confidence ${(decision.confidence * 100).toFixed(1)}% is below 50% minimum for execution`);
  }

  // 6. Validate action coherence
  if (decision.action === 'hold') {
    reasons.push('Decision action is "hold" — nothing to execute');
  }

  if (idempotencySlotAction && reasons.length > 0) {
    try {
      await clearIdempotency(userId, decision.pair, idempotencySlotAction);
    } catch {
      // best-effort — si la purge échoue, le slot expire seul après 5min
    }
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

function checkDataQuality(decision: CoordinatorDecision): {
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

  if (decision.agent_results.length === 0) {
    reasons.push('No agent results available — insufficient data');
    score -= 25;
  }

  if (decision.composite_score === 0) {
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

function estimateSlippage(decision: CoordinatorDecision): number {
  // Estimate slippage based on pair characteristics
  const pair = decision.pair.toUpperCase();

  // Major pairs: low slippage
  const majorPairs = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT', 'SOL/USDT', 'XRP/USDT'];
  if (majorPairs.includes(pair)) {
    return 0.05;
  }

  // Mid-cap: moderate slippage
  const midCapPairs = [
    'ADA/USDT', 'DOT/USDT', 'AVAX/USDT', 'MATIC/USDT', 'LINK/USDT',
    'ATOM/USDT', 'UNI/USDT', 'LTC/USDT',
  ];
  if (midCapPairs.includes(pair)) {
    return 0.15;
  }

  // Small cap: higher slippage
  return 0.5;
}
