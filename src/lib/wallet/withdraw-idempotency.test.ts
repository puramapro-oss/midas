import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWithdrawIdempotencyKey } from './withdraw-idempotency.ts';

test('génère une clé la première fois', () => {
  let calls = 0;
  const generate = () => `key-${++calls}`;
  const result = resolveWithdrawIdempotencyKey(null, 50, generate);
  assert.equal(result.key, 'key-1');
  assert.equal(result.amountEur, 50);
});

test('réutilise la même clé sur un retry du même montant (bug corrigé)', () => {
  let calls = 0;
  const generate = () => `key-${++calls}`;
  const first = resolveWithdrawIdempotencyKey(null, 50, generate);
  // Simule un retry après erreur réseau : même montant, état précédent conservé.
  const retry = resolveWithdrawIdempotencyKey(first, 50, generate);
  assert.equal(retry.key, first.key);
  assert.equal(calls, 1, 'generate() ne doit être appelé qu une seule fois pour 2 tentatives du même montant');
});

test('génère une nouvelle clé si le montant change (nouvelle intention de retrait)', () => {
  let calls = 0;
  const generate = () => `key-${++calls}`;
  const first = resolveWithdrawIdempotencyKey(null, 50, generate);
  const second = resolveWithdrawIdempotencyKey(first, 75, generate);
  assert.notEqual(second.key, first.key);
  assert.equal(second.amountEur, 75);
  assert.equal(calls, 2);
});
