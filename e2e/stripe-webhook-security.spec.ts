// =============================================================================
// MIDAS — E2E /api/stripe/webhook garde-fous sécurité (V4.1)
// Recette locale sans clé : signature absente et configuration indisponible.
// Ne prouve ni une signature cryptographique valide ni un paiement/provider.
// =============================================================================

import { test, expect } from '@playwright/test';

test.describe('/api/stripe/webhook — sécurité signature', () => {
  test('POST sans header stripe-signature → 400 "Signature manquante"', async ({
    request,
  }) => {
    const response = await request.post('/api/stripe/webhook', {
      data: JSON.stringify({ type: 'account.updated', data: { object: {} } }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(response.status()).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('Signature manquante');
  });

  test('POST avec signature mais sans configuration webhook → 500 explicite, aucun paiement', async ({
    request,
  }) => {
    const response = await request.post('/api/stripe/webhook', {
      data: JSON.stringify({ type: 'account.updated', data: { object: {} } }),
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': 't=1,v1=definitely-not-a-real-signature',
      },
    });
    expect(response.status()).toBe(500);
    const body = await response.json();
    expect(body.error).toBe('Webhook secret non configure');
  });
});
