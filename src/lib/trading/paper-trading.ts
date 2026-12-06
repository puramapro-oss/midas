// =============================================================================
// MIDAS — Paper Trading (calculs purs)
// Ouverture/clôture de positions simulées : capital fictif, prix réels du
// marché, aucun ordre envoyé à un exchange (D1=C/D2=A). Ne duplique pas les
// moteurs d'analyse/agents (src/lib/analysis, src/lib/ai) — purement le calcul
// de quantité/SL/TP à l'ouverture et de PnL à la clôture.
// =============================================================================

export const PAPER_SIMULATED_FEE_RATE = 0.001; // 0.1% — cohérent avec backtest-engine fee_rate

export interface PaperOpenParams {
  side: 'buy' | 'sell';
  entryPrice: number;
  quoteAmount: number;
  stopLossPct?: number;
  takeProfitPct?: number;
}

export interface PaperOpenComputed {
  quantity: number;
  stopLoss: number | null;
  takeProfit: number | null;
}

export function computePaperOpen(params: PaperOpenParams): PaperOpenComputed {
  const { side, entryPrice, quoteAmount, stopLossPct, takeProfitPct } = params;
  const quantity = quoteAmount / entryPrice;
  const stopLoss = stopLossPct
    ? entryPrice * (side === 'buy' ? 1 - stopLossPct / 100 : 1 + stopLossPct / 100)
    : null;
  const takeProfit = takeProfitPct
    ? entryPrice * (side === 'buy' ? 1 + takeProfitPct / 100 : 1 - takeProfitPct / 100)
    : null;
  return { quantity, stopLoss, takeProfit };
}

export interface PaperCloseParams {
  side: 'buy' | 'sell';
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  quoteAmount: number;
}

export interface PaperCloseComputed {
  pnl: number;
  pnlPct: number;
  fees: number;
}

export function computePaperClose(params: PaperCloseParams): PaperCloseComputed {
  const { side, entryPrice, exitPrice, quantity, quoteAmount } = params;
  const direction = side === 'buy' ? 1 : -1;
  const grossPnl = (exitPrice - entryPrice) * quantity * direction;
  const fees = quoteAmount * PAPER_SIMULATED_FEE_RATE;
  const pnl = grossPnl - fees;
  const pnlPct = quoteAmount > 0 ? (pnl / quoteAmount) * 100 : 0;
  return { pnl, pnlPct, fees };
}
