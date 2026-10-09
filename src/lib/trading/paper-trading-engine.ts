// =============================================================================
// MIDAS — Paper Trading Engine
// Simulated trade execution with real prices, fake slippage, and fees
// =============================================================================

import type { CoordinatorDecision } from '@/lib/agents/types';
import { createServiceClient } from '@/lib/supabase/server';
import type { TradeResult } from './trade-executor';

// Taux unique de frais simulés — partagé avec /api/trade/close pour que
// frais d'entrée et de sortie restent cohérents (source unique).
export const PAPER_FEE_RATE = 0.001; // 0.1% maker fee simulation
const PAPER_SLIPPAGE_RANGE = { min: 0.01, max: 0.15 }; // 0.01% to 0.15%

export async function executePaperTrade(
  decision: CoordinatorDecision,
  userId: string,
  requestedQuoteAmount?: number,
): Promise<TradeResult> {
  const supabase = createServiceClient();
  const timestamp = Date.now();

  if (!['buy', 'sell'].includes(decision.action) || !decision.pair) {
    return {
      success: false,
      trade_id: null,
      order_id: null,
      executed_price: 0,
      executed_quantity: 0,
      fees: 0,
      slippage_pct: 0,
      is_paper: true,
      error: 'Cannot execute paper trade for hold action',
      timestamp,
    };
  }

  // Validate inputs — fail closed on malformed data
  if (!Number.isFinite(decision.entry_price) || decision.entry_price <= 0) {
    return {
      success: false,
      trade_id: null,
      order_id: null,
      executed_price: 0,
      executed_quantity: 0,
      fees: 0,
      slippage_pct: 0,
      is_paper: true,
      error: `Invalid entry price: ${decision.entry_price}`,
      timestamp,
    };
  }

  if (!Number.isFinite(decision.position_size_pct) || decision.position_size_pct <= 0 || decision.position_size_pct > 100) {
    return {
      success: false,
      trade_id: null,
      order_id: null,
      executed_price: decision.entry_price,
      executed_quantity: 0,
      fees: 0,
      slippage_pct: 0,
      is_paper: true,
      error: `Invalid position size: ${decision.position_size_pct}%`,
      timestamp,
    };
  }

  if (requestedQuoteAmount !== undefined && (!Number.isFinite(requestedQuoteAmount) || requestedQuoteAmount <= 0)) {
    return {
      success: false,
      trade_id: null,
      order_id: null,
      executed_price: decision.entry_price,
      executed_quantity: 0,
      fees: 0,
      slippage_pct: 0,
      is_paper: true,
      error: `Invalid requested quote amount: ${requestedQuoteAmount}`,
      timestamp,
    };
  }

  // Simulate realistic slippage
  const slippagePct = simulateSlippage(decision.pair);
  const slippageDirection = decision.action === 'buy' ? 1 : -1;
  const executedPrice = decision.entry_price * (1 + (slippagePct / 100) * slippageDirection);

  // Get user's paper trading capital
  const { data: settings, error: settingsError } = await supabase
    .from('trading_settings')
    .select('paper_capital, capital_usd')
    .eq('user_id', userId)
    .single();

  const paperCapital = Number(settings?.paper_capital ?? settings?.capital_usd);

  // Calculate position size
  const riskPct = decision.position_size_pct;
  const positionValue = requestedQuoteAmount ?? paperCapital * (riskPct / 100);
  const quantity = executedPrice > 0 ? positionValue / executedPrice : 0;

  if (settingsError || !settings || ![paperCapital, positionValue, executedPrice, quantity].every(Number.isFinite) ||
      paperCapital <= 0 || positionValue <= 0 || quantity <= 0) {
    return {
      success: false,
      trade_id: null,
      order_id: null,
      executed_price: executedPrice,
      executed_quantity: 0,
      fees: 0,
      slippage_pct: slippagePct,
      is_paper: true,
      error: 'Calculated quantity is zero or negative',
      timestamp,
    };
  }

  // Calculate fees
  const fees = quantity * executedPrice * PAPER_FEE_RATE;

  // Generate a deterministic paper order ID
  const orderId = `PAPER-${userId.slice(0, 8)}-${timestamp}`;

  // Save paper trade to DB
  const { data: savedTrade, error: saveError } = await supabase
    .rpc('execute_paper_trade_atomic', { p_trade: {
      user_id: userId,
      exchange: 'paper',
      pair: decision.pair,
      side: decision.action === 'buy' ? 'buy' : 'sell',
      type: 'market',
      entry_price: executedPrice,
      quantity,
      quote_amount: positionValue,
      stop_loss: decision.stop_loss,
      take_profit: decision.take_profit,
      status: 'open',
      fees,
      slippage_pct: slippagePct,
      exchange_order_id: orderId,
      strategy: decision.strategy,
      confidence: decision.confidence,
      ai_reasoning: decision.reasoning,
      composite_score: decision.composite_score,
      risk_reward_ratio: decision.risk_reward_ratio,
      agent_results: decision.agent_results,
      is_paper_trade: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } })
    .single<{ id: string }>();

  if (saveError || !savedTrade?.id) {
    return {
      success: false,
      trade_id: null,
      order_id: orderId,
      executed_price: executedPrice,
      executed_quantity: quantity,
      fees,
      slippage_pct: slippagePct,
      is_paper: true,
      quota_exceeded: saveError?.code === 'P0001',
      error: `Failed to save paper trade: ${saveError?.message ?? 'persistence returned no trade'}`,
      timestamp,
    };
  }

  return {
    success: true,
    trade_id: savedTrade?.id ?? null,
    order_id: orderId,
    executed_price: executedPrice,
    executed_quantity: quantity,
    fees,
    slippage_pct: slippagePct,
    is_paper: true,
    error: null,
    timestamp,
  };
}

function simulateSlippage(pair: string): number {
  const upperPair = pair.toUpperCase();

  // Major pairs get lower slippage
  const majorPairs = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT', 'SOL/USDT'];
  const isMajor = majorPairs.includes(upperPair);

  const min = isMajor ? PAPER_SLIPPAGE_RANGE.min : PAPER_SLIPPAGE_RANGE.min * 2;
  const max = isMajor ? PAPER_SLIPPAGE_RANGE.max / 2 : PAPER_SLIPPAGE_RANGE.max;

  // Deterministic-ish but varied: use timestamp modulus for pseudo-random
  const seed = Date.now() % 1000;
  const normalized = seed / 1000;

  return min + normalized * (max - min);
}
