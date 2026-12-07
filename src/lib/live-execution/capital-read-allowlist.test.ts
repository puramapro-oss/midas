import assert from 'node:assert/strict';
import test from 'node:test';
import { qualifyCapitalInertAdmission } from './capital-admission.ts';
import {
  CAPITAL_FINANCIAL_AUTHORITY, CAPITAL_ORDER_TRANSPORT_ALLOWED, classifyCapitalRoute,
} from './capital-read-allowlist.ts';

test('order routes stay outside the read allowlist', () => {
  assert.equal(CAPITAL_FINANCIAL_AUTHORITY, false);
  assert.equal(CAPITAL_ORDER_TRANSPORT_ALLOWED, false);
  for (const route of [['POST', '/positions'], ['PUT', '/positions/deal-1'], ['DELETE', '/positions/deal-1'], ['POST', '/workingorders']] as const) {
    assert.throws(() => classifyCapitalRoute(route[0], route[1]), /CAPITAL_ORDER_FORBIDDEN/);
  }
  assert.equal(classifyCapitalRoute('POST', '/session'), 'session');
  assert.equal(classifyCapitalRoute('GET', '/accounts'), 'read');
  assert.equal(classifyCapitalRoute('GET', '/markets/EURUSD'), 'read');
  assert.equal(classifyCapitalRoute('GET', '/markets?searchTerm=EURUSD'), 'read');
  assert.throws(() => classifyCapitalRoute('GET', '/positions/deal-1'), /CAPITAL_ROUTE_NOT_ALLOWLISTED/);
  assert.throws(() => classifyCapitalRoute('DELETE', '/positions/deal-1'), /CAPITAL_ORDER_FORBIDDEN/);
});

test('inert admission cannot grant financial authority', () => {
  const account = {
    provider: 'capital' as const, ownerId: 'owner-1', accountId: 'account-1', environment: 'demo' as const,
    currency: 'EUR', currencyDigits: 2, verified: true as const, evidenceRef: 'evidence-1', observedAt: 1_000,
  };
  const money = { minor: 100, unit: 'minor-account-currency' as const, currency: 'EUR', currencyDigits: 2, contractRef: 'contract-1' };
  const input = {
    identity: account, expectedIdentity: { ...account },
    policy: {
      provider: 'capital' as const, version: 'policy-1', maxAgeMs: 5_000, maxSpreadBps: 20,
      maxNotional: { ...money, minor: 10_000 }, maxLoss: { ...money, minor: 1_000 },
      remainingDailyLoss: { ...money, minor: 1_000 }, minimumFreeMargin: { ...money, minor: 10 },
    },
    permit: {
      state: 'persisted' as const, provider: 'capital' as const, accountId: account.accountId, ownerId: account.ownerId,
      environment: 'demo' as const, intentId: 'intent-1', ledgerRef: 'ledger-1', fencingToken: 'fence-1',
      expiresAt: 2_000, uncertain: false as const, committed: true as const, winner: true as const,
      operation: 'openPosition' as const, target: 'EURUSD', idempotencyKey: 'idem-0001',
      requestFingerprint: 'a'.repeat(64),
    },
    now: 1_500, observedAt: 1_400, bid: 1.1, ask: 1.1001, operation: 'openPosition' as const,
    idempotencyKey: 'idem-0001', requestFingerprint: 'a'.repeat(64), tradingAllowed: true as const,
    investorMode: false as const, intentId: 'intent-1', epic: 'EURUSD', size: 0.01, minSize: 0.01,
    maxSize: 10, sizeStep: 0.01, notional: money, stressedLoss: money, freeMargin: { ...money, minor: 5_000 },
    requiredMargin: { ...money, minor: 100 },
  };
  const admission = qualifyCapitalInertAdmission(input);
  assert.equal(admission.financialAuthority, false);
  assert.equal(admission.qualificationOnly, true);
});
