// PREPARED_NOT_RUN. T1 owns browser/server orchestration and evidence capture.
// Requires an already authenticated Pro user, existing page and local server.
// Does not create a context/session or mock the backtest HTTP response.
import assert from 'node:assert/strict';
import { assertPositiveReply, assertPositiveScreen } from './assertions.mjs';

export async function runPositiveBacktestOnExistingPage(page, expect, fixture, expected) {
  assert.equal(new URL(page.url()).pathname, '/dashboard/backtesting');
  await expect(page.getByTestId('run-backtest-button')).toBeEnabled();
  await expect(page.getByTestId('upgrade-prompt')).toHaveCount(0);
  // Set after login. Timers continue; Date is fixed for periodToDates only.
  // T1 restores its own clock after capturing the result.
  await page.clock.setFixedTime(new Date(fixture.browser_clock));
  for (const [label, option] of [['Paire', 'BTC/USDT'], ['Période', '1 mois'],
    ['Stratégie', 'DCA'], ['Stop Loss', '3%'], ['Take Profit', '5%']]) {
    await page.getByRole('combobox', { name: label, exact: true }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
  }
  await page.getByTestId('capital-input').fill('10000');
  const replyPromise = page.waitForResponse(response => new URL(response.url()).pathname === '/api/backtest/run'
    && response.request().method() === 'POST');
  await page.getByTestId('run-backtest-button').click();
  const response = await replyPromise;
  assert.deepEqual(response.request().postDataJSON(), fixture.request);
  assert.equal(response.status(), 200);
  const body = await response.json();
  assertPositiveReply(body, fixture, expected);
  await assertPositiveScreen(page, expect, expected);
  // Caller must capture/inspect desktop and mobile screens and retain the actual
  // response, fixture identity and server synthetic-fetch trace with its SHA.
  return body;
}
