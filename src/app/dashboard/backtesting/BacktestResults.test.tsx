import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildSummary } from '@/lib/trading/backtest-stats';
import { formatPaperNumber } from '../paper/paper-view';
import BacktestResults from './BacktestResults';

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it('V07 keeps complete KPI digits together, allows the unit to wrap and retains undefined ratios', async () => {
  // Presentation fixture, not evidence of a simulated financial result.
  const result = { ...buildSummary([], { initialCapital: 1000, peakEquity: 1000, maxDrawdown: 0,
    maxDrawdownPct: 0, totalFees: 0, maxConsecutiveWins: 0, maxConsecutiveLosses: 0 }),
    total_trades: 1, total_pnl_pct: 1234.56123457, total_pnl: 12345.6123457 };
  await act(async () => root.render(<BacktestResults result={result} />));
  const kpi = Array.from(container.querySelectorAll('[data-testid]')).find(
    element => element.getAttribute('data-testid') === 'result-p&l-net-simulé'
  )!;
  expect(kpi).toBeDefined();
  const number = kpi.querySelector('[data-testid="backtest-kpi-number"]')!;
  expect(number.textContent).toBe(formatPaperNumber(result.total_pnl_pct, true));
  expect(number.className).toContain('whitespace-nowrap');
  expect(number.parentElement!.textContent).toBe(`${formatPaperNumber(result.total_pnl_pct, true)} %`);
  expect(number.parentElement!.className).not.toContain('break-words');
  expect(container.textContent).toContain(`${formatPaperNumber(result.total_pnl, true)} USDT`);
  expect(container.textContent).toContain('Indéfini');
  expect(kpi.parentElement!.className).not.toContain('min-[360px]:grid-cols-2');
  // DOM contract only: mobile geometry is independently verified in-browser.
});
