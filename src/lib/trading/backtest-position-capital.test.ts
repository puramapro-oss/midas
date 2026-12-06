// =============================================================================
// MIDAS — Backtest Position Tests (Capital accounting)
// Régression + fuzz : closeTrade() ne doit jamais réinjecter le notionnel.
// Bug corrigé 2026-10-07 (cf ERRORS.md) : capital += netPnl + quantity*entryPrice
// doublait le notionnel à chaque trade clôturé, invalidant tous les résultats
// de backtest produits avant ce correctif.
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { closeTrade, type ActivePosition, type PositionState } from './backtest-position';
import type { Candle, BacktestConfig } from '@/types/trading';
import { makeLcg, randRange } from '@/lib/test-utils/lcg';

const defaultConfig: BacktestConfig = {
  symbol: 'BTC/USDT',
  timeframe: '1h',
  strategy: 'test',
  start_date: '2024-01-01',
  end_date: '2024-02-01',
  initial_capital: 10000,
  leverage: 1,
  fee_rate: 0.001,
  slippage_pct: 0.1,
  take_profit_pct: 4,
  stop_loss_pct: 2,
  trailing_stop: false,
  trailing_stop_pct: 0,
  max_concurrent_positions: 1,
  use_ai_signals: false,
  custom_params: {},
};

function createState(): PositionState {
  return {
    capital: 10000,
    position: null,
    trades: [],
    totalFees: 0,
    consecutiveWins: 0,
    consecutiveLosses: 0,
    maxConsecutiveWins: 0,
    maxConsecutiveLosses: 0,
  };
}

function createCandle(close: number): Candle {
  return { timestamp: Date.now(), open: close, high: close, low: close, close, volume: 100 };
}

function openPosition(side: 'buy' | 'sell', entryPrice: number, quantity: number): ActivePosition {
  return {
    side,
    entryPrice,
    quantity,
    stopLoss: side === 'buy' ? entryPrice * 0.5 : entryPrice * 1.5,
    takeProfit: side === 'buy' ? entryPrice * 1.5 : entryPrice * 0.5,
    trailingStopHighest: entryPrice,
    trailingStopLowest: entryPrice,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };
}

test('closeTrade: capital moves by exactly netPnl, never by notional + netPnl (regression)', () => {
  const state = createState();
  const capitalBefore = state.capital;

  state.position = openPosition('buy', 100, 20); // notional = 2000

  closeTrade(state, 105, 'take_profit', createCandle(105), defaultConfig);

  const trade = state.trades[0];
  assert.ok(trade);
  const expectedCapital = capitalBefore + trade.pnl;

  assert.ok(
    Math.abs(state.capital - expectedCapital) < 1e-9,
    `capital=${state.capital} doit valoir capitalBefore+netPnl=${expectedCapital}, pas +notional (${expectedCapital + 2000})`
  );
  assert.notEqual(Math.round(state.capital), Math.round(expectedCapital + 2000));
});

test('closeTrade: property — over N random open/close round-trips, capital delta always equals netPnl (fuzz, LCG seed=1337)', () => {
  const rng = makeLcg(1337);
  const ROUNDS = 2000;

  for (let i = 0; i < ROUNDS; i++) {
    const state = createState();
    const capitalBefore = state.capital;
    const side: 'buy' | 'sell' = rng() < 0.5 ? 'buy' : 'sell';
    const entryPrice = randRange(rng, 1, 100_000);
    const quantity = randRange(rng, 0.0001, 50);
    const exitPrice = randRange(rng, 1, 100_000);

    state.position = openPosition(side, entryPrice, quantity);
    closeTrade(state, exitPrice, 'timeout', createCandle(exitPrice), defaultConfig);

    const trade = state.trades[0];
    assert.ok(trade, `round ${i}: trade should be recorded`);
    const expected = capitalBefore + trade.pnl;

    assert.ok(
      Math.abs(state.capital - expected) < 1e-6 * Math.max(1, Math.abs(expected)),
      `round ${i}: capital=${state.capital} should equal capitalBefore+netPnl=${expected} (side=${side}, entry=${entryPrice}, qty=${quantity}, exit=${exitPrice})`
    );
  }
});
