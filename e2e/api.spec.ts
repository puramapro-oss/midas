import { test, expect } from '@playwright/test';
import { expectUnavailablePrices } from './local-provider-contracts';

test.describe('API routes', () => {
  test('GET /api/market/prices reports unavailable without provider I/O', async ({ request }) => {
    const response = await request.get('/api/market/prices');
    await expectUnavailablePrices(response);
  });

  test('POST /api/chat without auth returns 401', async ({ request }) => {
    const response = await request.post('/api/chat', {
      data: { message: 'test' },
    });
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ error: 'Non autorise' });
  });

  test('POST /api/trade/execute is forbidden by NIYAMA', async ({ request }) => {
    const response = await request.post('/api/trade/execute', {
      data: { pair: 'BTC/USDT', side: 'buy', amount: 100 },
    });
    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ error: 'MIDAS est limité à l’information générale et à la simulation éducative.' });
  });

  test('POST /api/signals/generate is forbidden by NIYAMA', async ({ request }) => {
    const response = await request.post('/api/signals/generate', {
      data: {},
    });
    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ error: 'MIDAS est limité à l’information générale et à la simulation éducative.' });
  });

  test('Security headers are present on API', async ({ request }) => {
    const response = await request.get('/api/market/prices');
    const headers = response.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
  });
});
