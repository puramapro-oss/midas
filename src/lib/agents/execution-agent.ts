// =============================================================================
// MIDAS — Execution Agent
// Analyse pédagogique uniquement. Aucune exécution, cotation exécutable ou
// promesse de frais fournisseur ne peut être déduite de bougies OHLC.
// =============================================================================

import type { AgentResult, Candle } from './types';
import { publishHeartbeat, publishSignal } from './agent-bus';

interface ExecutionInput {
  pair: string;
  action: 'buy' | 'sell' | 'hold';
  entry_price: number;
  stop_loss: number;
  take_profit: number;
  position_size_usd: number;
  candles: Candle[];
}

/**
 * Simulation de sensibilité à la volatilité, sans carnet d'ordres ni fill.
 */
export async function analyzeExecution(input: ExecutionInput): Promise<AgentResult> {
  const startMs = Date.now();
  const reasons: string[] = [];
  let signal: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  let score = 0;
  let confidence = 0.5;

  if (input.action === 'hold') {
    reasons.push('Action HOLD : aucune exécution requise');
    confidence = 1;
  } else if (!['buy', 'sell'].includes(input.action) ||
      !/^[A-Z0-9]{2,20}\/USDT$/.test(input.pair) || input.pair === 'USDT/USDT' ||
      ![input.entry_price, input.stop_loss, input.take_profit, input.position_size_usd].every(v => Number.isFinite(v) && v > 0) ||
      !Array.isArray(input.candles) || input.candles.some((c, i) =>
        !Number.isFinite(c.timestamp) || ![c.open, c.high, c.low, c.close].every(v => Number.isFinite(v) && v > 0) ||
        !Number.isFinite(c.volume) || c.volume < 0 || c.high < Math.max(c.open, c.close, c.low) ||
        c.low > Math.min(c.open, c.close) || (i > 0 && c.timestamp <= input.candles[i - 1].timestamp))) {
    reasons.push('Paramètres ou historique invalides : simulation indisponible');
    signal = 'bearish'; score = -1; confidence = 0;
  } else if (input.candles.length < 5) {
    reasons.push('Données de marché insuffisantes pour estimer le slippage');
    confidence = 0.2;
  } else {
    // Hypothèse de sensibilité issue du range OHLC; aucun spread observé.
    const recent = input.candles.slice(-5);
    const avgRange =
      recent.reduce((s, c) => s + (c.high - c.low) / c.close, 0) / recent.length;
    const estimatedSlippagePct = avgRange * 0.15; // ~15% du range moyen
    const slippageUsd = input.position_size_usd * estimatedSlippagePct;

    reasons.push(
      `Hypothèse de slippage simulé : ${(estimatedSlippagePct * 100).toFixed(3)}% (~${slippageUsd.toFixed(2)} USDT), non exécutable`,
    );

    // Validation entry/SL/TP cohérence
    const validBuy =
      input.action === 'buy' &&
      input.stop_loss < input.entry_price &&
      input.take_profit > input.entry_price;
    const validSell =
      input.action === 'sell' &&
      input.stop_loss > input.entry_price &&
      input.take_profit < input.entry_price;

    if (!validBuy && !validSell) {
      reasons.push('⚠️ Paramètres SL/TP incohérents avec l\'action');
      signal = 'bearish';
      score = -0.5;
      confidence = 0.9;
    } else {
      const rr =
        input.action === 'buy'
          ? (input.take_profit - input.entry_price) / (input.entry_price - input.stop_loss)
          : (input.entry_price - input.take_profit) / (input.stop_loss - input.entry_price);
      reasons.push(`R/R ratio : ${rr.toFixed(2)}`);

      if (rr >= 2) {
        signal = 'bullish';
        score = 0.4;
        confidence = 0.85;
        reasons.push('R/R favorable pour la simulation');
      } else if (rr >= 1.5) {
        signal = 'bullish';
        score = 0.2;
        confidence = 0.7;
      } else {
        signal = 'bearish';
        score = -0.3;
        confidence = 0.8;
        reasons.push('⚠️ R/R insuffisant (< 1.5)');
      }

      reasons.push('Frais, spread et prix exécutable indisponibles : aucun ordre ni route fournisseur validés');
    }
  }

  const result: AgentResult = {
    agent_name: 'execution',
    signal,
    score,
    confidence,
    reasoning: reasons.join(' • '),
    data: {
      action: input.action,
      pair: input.pair,
      candles_analyzed: Array.isArray(input.candles) ? input.candles.length : 0,
      price_basis: 'ohlc_simulation', executable: false,
      duration_ms: Date.now() - startMs,
    },
    timestamp: new Date(),
  };

  await publishHeartbeat({
    name: 'execution',
    status: 'running',
    last_beat_ms: Date.now(),
    metrics: { last_score: score, duration_ms: Date.now() - startMs },
  });

  await publishSignal({
    agent: 'execution',
    type: 'execution_dryrun',
    symbol: input.pair,
    direction: signal,
    confidence,
    reasoning: result.reasoning,
    data: result.data,
    ts: Date.now(),
  });

  return result;
}
