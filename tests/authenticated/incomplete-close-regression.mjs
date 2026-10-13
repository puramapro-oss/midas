import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

// Exact T8-626-PAPER-02 downstream-corruption regression. The real API must
// refuse the close and SQL must stay open. Only this disposable proxy response
// is corrupted; no mock replaces Auth, authorization, the engine or SQL.
export async function incompleteCloseRegression({ page, fixtures, barrier, tradeId, sql }) {
  const original = barrier.intercept;
  const pathname = `/api/paper/trades/${tradeId}/close`;
  let observation;
  let used = false;
  barrier.intercept = (request, response, upstream, headers) => {
    if (used || request.method !== 'POST' || request.url !== pathname) return original(request, response, upstream, headers);
    used = true;
    const chunks = [];
    upstream.on('data', chunk => chunks.push(chunk));
    upstream.on('end', () => {
      const refused = upstream.statusCode >= 400;
      observation = { upstreamStatus: upstream.statusCode, injectedStatus: refused ? 200 : null,
        provenance: 'synthetic downstream corruption after real application refusal', path: pathname };
      if (!refused) { response.writeHead(upstream.statusCode, headers).end(Buffer.concat(chunks)); return; }
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private,no-store' })
        .end(JSON.stringify({ trade: { id: tradeId, status: 'closed', closed_at: new Date().toISOString() } }));
    });
    return true;
  };
  try {
    fixtures.mode = 'outage';
    await page.getByTestId('paper-close-' + tradeId).click();
    await expect.poll(() => observation?.upstreamStatus).toBe(503);
    assert.equal(observation.injectedStatus, 200);
    await expect(page.getByTestId('paper-page').getByRole('alert')).toContainText('Clôture non confirmée');
    await expect(page.getByText('Clôture simulée confirmée.', { exact: false })).toBeHidden();
    await expect(page.getByTestId('paper-stat-pnl')).toHaveText('—');
    assert.equal((await sql()).status, 'open');
    const reread = page.waitForResponse(r => new URL(r.url()).pathname === '/api/paper/trades' && r.request().method() === 'GET');
    await page.getByTestId('paper-refresh').click();
    assert.equal((await reread).status(), 200);
    await expect(page.getByTestId('paper-close-' + tradeId)).toBeDisabled();
    await expect(page.getByTestId('paper-page').getByRole('alert')).toContainText('Clôture non confirmée');
    assert.equal((await sql()).status, 'open');
    return { ...observation, sqlStatus: 'open', falseSuccess: false, reread: 'authenticated GET; still open; mutation stays blocked' };
  } finally { fixtures.mode = 'available'; barrier.intercept = original; }
}
