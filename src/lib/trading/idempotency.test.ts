import test from 'node:test';
import assert from 'node:assert/strict';
import type { IdempotencyRedisClient } from './idempotency.ts';
import { checkIdempotency, clearIdempotency, generateIdempotencyKey } from './idempotency.ts';

// Client en mémoire — même contrat INCR/EXPIRE/DEL que Redis, sans réseau.
function fakeRedis(): IdempotencyRedisClient & { counts: Map<string, number> } {
  const counts = new Map<string, number>();
  return {
    counts,
    async incr(key: string) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    },
    async expire() {
      return 1;
    },
    async del(key: string) {
      counts.delete(key);
      return 1;
    },
  };
}

test('idempotency: 1er appel pour une paire/side n est pas un doublon', async () => {
  const client = fakeRedis();
  const isDuplicate = await checkIdempotency('user-1', 'BTC/USDT', 'buy', client);
  assert.equal(isDuplicate, false);
});

test('idempotency: 2e appel immédiat (même user/pair/side) est détecté comme doublon', async () => {
  const client = fakeRedis();
  await checkIdempotency('user-1', 'BTC/USDT', 'buy', client);
  const isDuplicate = await checkIdempotency('user-1', 'BTC/USDT', 'buy', client);
  assert.equal(isDuplicate, true);
});

test('idempotency: paires ou sides différents ne collisionnent pas (clés isolées)', async () => {
  const client = fakeRedis();
  const a = await checkIdempotency('user-1', 'BTC/USDT', 'buy', client);
  const b = await checkIdempotency('user-1', 'ETH/USDT', 'buy', client);
  const c = await checkIdempotency('user-1', 'BTC/USDT', 'sell', client);
  const d = await checkIdempotency('user-2', 'BTC/USDT', 'buy', client);
  assert.equal(a, false);
  assert.equal(b, false);
  assert.equal(c, false);
  assert.equal(d, false);
});

test('idempotency: deux décisions concurrentes sur le même slot — une seule passe (protection doublon réelle)', async () => {
  const client = fakeRedis();
  const [first, second] = await Promise.all([
    checkIdempotency('user-1', 'BTC/USDT', 'buy', client),
    checkIdempotency('user-1', 'BTC/USDT', 'buy', client),
  ]);
  // Une des deux a forcément vu le compteur à 1 (pas doublon), l'autre à 2+ (doublon).
  assert.equal([first, second].filter((v) => v === false).length, 1);
  assert.equal([first, second].filter((v) => v === true).length, 1);
});

test('idempotency: clearIdempotency libère le slot — un retry légitime après rejet n est plus bloqué', async () => {
  const client = fakeRedis();
  await checkIdempotency('user-1', 'BTC/USDT', 'buy', client); // pose le slot (simulate() rejette ensuite ailleurs)
  await clearIdempotency('user-1', 'BTC/USDT', 'buy', client); // simulate() le libère car reasons.length > 0
  const retry = await checkIdempotency('user-1', 'BTC/USDT', 'buy', client);
  assert.equal(retry, false, 'le retry doit repasser pour non-doublon après la purge');
});

test('idempotency: clearIdempotency ne touche pas les autres slots (pair/side/user différents)', async () => {
  const client = fakeRedis();
  await checkIdempotency('user-1', 'BTC/USDT', 'buy', client);
  await checkIdempotency('user-1', 'ETH/USDT', 'buy', client);
  await clearIdempotency('user-1', 'BTC/USDT', 'buy', client);
  const ethStillDuplicate = await checkIdempotency('user-1', 'ETH/USDT', 'buy', client);
  assert.equal(ethStillDuplicate, true, 'ETH/USDT n a pas été purgé, doit rester détecté comme doublon');
});

test('generateIdempotencyKey: même bucket (5min) produit la même clé', () => {
  const t0 = 1_700_000_000_000;
  const key1 = generateIdempotencyKey('user-1', 'BTC/USDT', 'buy', t0);
  const key2 = generateIdempotencyKey('user-1', 'BTC/USDT', 'buy', t0 + 60_000);
  assert.equal(key1, key2);
});

test('generateIdempotencyKey: bucket suivant (>5min) produit une clé différente', () => {
  const t0 = 1_700_000_000_000;
  const key1 = generateIdempotencyKey('user-1', 'BTC/USDT', 'buy', t0);
  const key2 = generateIdempotencyKey('user-1', 'BTC/USDT', 'buy', t0 + 301_000);
  assert.notEqual(key1, key2);
});
