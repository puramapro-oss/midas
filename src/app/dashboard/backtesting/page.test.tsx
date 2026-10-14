import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { historicalWindow } from '@/lib/exchange/candle-contract';
import { buildSummary } from '@/lib/trading/backtest-stats';
import type { BacktestRequest } from '@/lib/trading/backtest-client';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ profile: { plan: 'pro' }, loading: false }) }));
vi.mock('./BacktestResults', () => ({ default: () => null }));
import BacktestingPage from './page';

let root: Root, container: HTMLDivElement;
const network = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', network);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Real page and response validator; only Auth and financial chart decoration
// are mocked. This proves DOM behaviour, not a browser visual review.
function fixture(request: BacktestRequest, warnings: string[]) {
  const window = historicalWindow(Date.parse(request.startDate), Date.parse(request.endDate), '4h');
  const equity = Array.from({ length: window.count + 1 }, (_, i) => ({ timestamp: window.first + i * window.step, value: request.capital }));
  const summary = buildSummary([], { initialCapital: request.capital, peakEquity: request.capital,
    maxDrawdown: 0, maxDrawdownPct: 0, totalFees: 0, maxConsecutiveWins: 0, maxConsecutiveLosses: 0 }, equity, window.step);
  summary.metric_warnings = warnings;
  return {
    currency: 'USDT', pnl_basis: 'net', market_data_source: 'synthetic-v03-r1',
    coverage: { complete: true, first_open_time: window.first, end_exclusive: window.endExclusive, candles: window.count, warmup_candles: 50 },
    assumptions: { execution: 'next_bar_open', intrabar: 'stop_before_target', fees: 'simulated', slippage: 'fixed_percentage', finalPosition: 'forced_closed', valuation: 'bar_close', monthlyReturns: 'realized_cash_without_empty_months' },
    result: {
      config: { symbol: request.pair, strategy: request.strategy, timeframe: request.timeframe, initial_capital: request.capital, start_date: request.startDate, end_date: request.endDate, stop_loss_pct: request.stopLossPct, take_profit_pct: request.takeProfitPct },
      summary, trades: [], monthly_returns: [], equity_curve: equity, drawdown_curve: equity.map(point => ({ ...point, value: 0 })),
    },
  };
}

describe('V03-R1 unknown metric warnings', () => {
  for (const warning of ['constructor', 'toString', '__proto__', 'future_<b data-injected="true">X</b>']) {
    it(`renders ${warning} as escaped unknown text without React diagnostics`, async () => {
      // Spy preserves the real console: no diagnostic is filtered or hidden.
      const errors = vi.spyOn(console, 'error');
      network.mockImplementation(async (url: string, options: RequestInit) => {
        expect(url).toBe('/api/backtest/run');
        expect(options.method).toBe('POST');
        return new Response(JSON.stringify(fixture(JSON.parse(String(options.body)), [warning])), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        });
      });
      await act(async () => root.render(<BacktestingPage />));
      await act(async () => (container.querySelector('[data-testid="run-backtest-button"]') as HTMLButtonElement).click());
      expect(network).toHaveBeenCalledTimes(1);
      expect(container.querySelector('[role="alert"]')).toBeNull();
      const status = container.querySelector('[role="status"]');
      expect(status).not.toBeNull();
      expect(Array.from(status!.querySelectorAll('p')).slice(2).map(node => node.textContent))
        .toEqual([`Limite statistique non reconnue : ${warning}`]);
      expect(container.querySelectorAll('[data-injected]')).toHaveLength(0);
      if (warning.includes('<b')) expect(status!.innerHTML).toContain('&lt;b');
      expect(errors).not.toHaveBeenCalled();
    });
  }
});

describe('mobile validation error recovery', () => {
  it('focuses the alert and brings it into view without issuing a request', async () => {
    const previousScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      await act(async () => root.render(<BacktestingPage />));
      const capital = container.querySelector('[data-testid="capital-input"]') as HTMLInputElement;
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      expect(valueSetter).toBeDefined();
      await act(async () => {
        valueSetter!.call(capital, '0');
        capital.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        (container.querySelector('[data-testid="run-backtest-button"]') as HTMLButtonElement).click();
      });

      const alert = container.querySelector('[data-testid="backtest-error"]') as HTMLDivElement;
      expect(alert).not.toBeNull();
      expect(alert.tabIndex).toBe(-1);
      expect(document.activeElement).toBe(alert);
      expect(scrollIntoView).toHaveBeenCalledOnce();
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });
      expect(network).not.toHaveBeenCalled();
    } finally {
      if (previousScrollIntoView) {
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
          configurable: true,
          value: previousScrollIntoView,
        });
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
      }
    }
  });
});
