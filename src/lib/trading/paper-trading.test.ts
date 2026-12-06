import test from 'node:test';
import assert from 'node:assert/strict';
import { computePaperOpen, computePaperClose, PAPER_SIMULATED_FEE_RATE } from './paper-trading.ts';

test('computePaperOpen: quantité = montant / prix d\'entrée', () => {
  const { quantity } = computePaperOpen({ side: 'buy', entryPrice: 50_000, quoteAmount: 1000 });
  assert.equal(quantity, 0.02);
});

test('computePaperOpen: SL/TP absents si pourcentages non fournis', () => {
  const { stopLoss, takeProfit } = computePaperOpen({ side: 'buy', entryPrice: 100, quoteAmount: 1000 });
  assert.equal(stopLoss, null);
  assert.equal(takeProfit, null);
});

test('computePaperOpen: LONG — stop loss sous le prix d\'entrée, take profit au-dessus', () => {
  const { stopLoss, takeProfit } = computePaperOpen({
    side: 'buy',
    entryPrice: 100,
    quoteAmount: 1000,
    stopLossPct: 5,
    takeProfitPct: 10,
  });
  assert.equal(stopLoss, 95);
  assert.ok(Math.abs((takeProfit ?? 0) - 110) < 1e-9);
});

test('computePaperOpen: SHORT — stop loss au-dessus du prix d\'entrée, take profit sous', () => {
  const { stopLoss, takeProfit } = computePaperOpen({
    side: 'sell',
    entryPrice: 100,
    quoteAmount: 1000,
    stopLossPct: 5,
    takeProfitPct: 10,
  });
  assert.equal(stopLoss, 105);
  assert.equal(takeProfit, 90);
});

test('computePaperClose: LONG gagnant — pnl positif net des frais simulés', () => {
  const { pnl, pnlPct, fees } = computePaperClose({
    side: 'buy',
    entryPrice: 100,
    exitPrice: 110,
    quantity: 10,
    quoteAmount: 1000,
  });
  // gross = (110-100)*10 = 100 ; fees = 1000*0.001 = 1 ; pnl = 99
  assert.equal(fees, 1000 * PAPER_SIMULATED_FEE_RATE);
  assert.equal(pnl, 99);
  assert.equal(pnlPct, 9.9);
});

test('computePaperClose: LONG perdant — pnl négatif', () => {
  const { pnl } = computePaperClose({
    side: 'buy',
    entryPrice: 100,
    exitPrice: 90,
    quantity: 10,
    quoteAmount: 1000,
  });
  // gross = (90-100)*10 = -100 ; pnl = -101
  assert.equal(pnl, -101);
});

test('computePaperClose: SHORT — direction inversée (prix baisse = gain)', () => {
  const { pnl } = computePaperClose({
    side: 'sell',
    entryPrice: 100,
    exitPrice: 90,
    quantity: 10,
    quoteAmount: 1000,
  });
  // gross = (90-100)*10*(-1) = 100 ; pnl = 99
  assert.equal(pnl, 99);
});

test('computePaperClose: SHORT perdant — prix monte', () => {
  const { pnl } = computePaperClose({
    side: 'sell',
    entryPrice: 100,
    exitPrice: 110,
    quantity: 10,
    quoteAmount: 1000,
  });
  // gross = (110-100)*10*(-1) = -100 ; pnl = -101
  assert.equal(pnl, -101);
});

test('computePaperClose: quoteAmount nul — pnlPct ne divise jamais par zéro', () => {
  const { pnlPct } = computePaperClose({
    side: 'buy',
    entryPrice: 100,
    exitPrice: 110,
    quantity: 10,
    quoteAmount: 0,
  });
  assert.equal(pnlPct, 0);
});
