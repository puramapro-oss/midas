import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONSUMERS, createVault, issueToken, KEY_ALIASES, planMobileCompatibleRotation, rollback, rotateAll, verifyToken,
} from './rotation-quatre-cles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const oldValues = {
  JWT_SECRET: 'synthetic-jwt-secret-old-01',
  ANON_KEY: 'synthetic-anon-key-old-0001',
  SERVICE_ROLE_KEY: 'synthetic-service-role-old-1',
  POSTGRES_PASSWORD: 'synthetic-postgres-password-old',
};
const nextValues = {
  JWT_SECRET: 'synthetic-jwt-secret-new-02',
  ANON_KEY: 'synthetic-anon-key-new-0002',
  SERVICE_ROLE_KEY: 'synthetic-service-role-new-2',
  POSTGRES_PASSWORD: 'synthetic-postgres-password-new',
};

test('consumers of the four keys exist and name them', () => {
  for (const [name, files] of Object.entries(CONSUMERS)) {
    assert.ok(files.length > 0, name);
    for (const relative of files) {
      const text = fs.readFileSync(path.join(root, relative), 'utf8');
      assert.ok(text.includes(name), `${relative} missing ${name}`);
    }
  }
  assert.deepEqual(KEY_ALIASES.ANON_KEY, ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_SUPABASE_ANON_KEY']);
  assert.deepEqual(KEY_ALIASES.SERVICE_ROLE_KEY, ['SUPABASE_SERVICE_ROLE_KEY']);
});

test('scheduled rotation invalidates sessions and rollback restores the same synthetic vault', () => {
  const vault = createVault(oldValues);
  const anon = issueToken(vault, 'anon');
  const service = issueToken(vault, 'service_role');
  assert.equal(verifyToken(vault, anon), true);
  const result = rotateAll(vault, nextValues, { reason: 'scheduled' });
  assert.deepEqual(result.rotated, ['JWT_SECRET', 'ANON_KEY', 'SERVICE_ROLE_KEY', 'POSTGRES_PASSWORD']);
  assert.equal(verifyToken(vault, anon), false);
  assert.equal(verifyToken(vault, service), false);
  assert.deepEqual(vault.sessions, []);
  assert.equal(vault.current.NEXT_PUBLIC_SUPABASE_ANON_KEY, nextValues.ANON_KEY);
  assert.equal(vault.current.EXPO_PUBLIC_SUPABASE_ANON_KEY, nextValues.ANON_KEY);
  assert.equal(vault.current.SUPABASE_SERVICE_ROLE_KEY, nextValues.SERVICE_ROLE_KEY);
  assert.equal(verifyToken(vault, issueToken(vault, 'anon')), true);
  assert.deepEqual(rollback(vault), { restored: true });
  assert.equal(verifyToken(vault, anon), true);
  assert.equal(vault.current.POSTGRES_PASSWORD, oldValues.POSTGRES_PASSWORD);
});

test('a compromise rotation refuses to reactivate the previous token', () => {
  const vault = createVault(oldValues);
  const anon = issueToken(vault, 'anon');
  rotateAll(vault, nextValues, { reason: 'compromise' });
  assert.throws(() => rollback(vault), /COMPROMISED_SECRET_ROLLBACK_FORBIDDEN/);
  assert.equal(verifyToken(vault, anon), false);
  assert.equal(vault.current.JWT_SECRET, nextValues.JWT_SECRET);
});

test('the mobile binary has one baked anon key and cannot refresh across a JWT rotation', () => {
  const source = fs.readFileSync(path.join(root, 'mobile/lib/supabase.ts'), 'utf8');
  assert.equal((source.match(/createClient\(/g) ?? []).length, 1);
  assert.match(source, /process\.env\.EXPO_PUBLIC_SUPABASE_ANON_KEY/);
  assert.match(source, /autoRefreshToken:\s*true/);
  assert.equal(source.includes('eyJ'), false);
  const vault = createVault(oldValues);
  const anon = issueToken(vault, 'anon');
  rotateAll(vault, nextValues, { reason: 'scheduled' });
  assert.equal(verifyToken(vault, anon), false);
  assert.equal(vault.current.EXPO_PUBLIC_SUPABASE_ANON_KEY, nextValues.ANON_KEY);
  assert.deepEqual(rollback(vault), { restored: true });
  assert.equal(verifyToken(vault, anon), true);
  assert.equal(vault.current.EXPO_PUBLIC_SUPABASE_ANON_KEY, oldValues.ANON_KEY);
});

test('ONE and IAO stay in the same anon-key window without an invented path', () => {
  const text = fs.readFileSync(path.join(root, 'deploy/ovh/ROTATION-QUATRE-CLES.md'), 'utf8');
  assert.match(text, /ONE et IAO/);
  assert.match(text, /même fenêtre/);
  assert.equal(Object.values(CONSUMERS).flat().some((file) => /one|iao/i.test(file)), false);
});

test('published mobile builds hold the JWT lot and a server-only database password stays unlaunched', () => {
  const vault = createVault(oldValues);
  const anon = issueToken(vault, 'anon');
  const held = planMobileCompatibleRotation({});
  assert.equal(held.launch, false);
  assert.equal(held.dualSecret, false);
  assert.equal(held.jwtSecret, 'HOLD');
  assert.equal(held.anonKey, 'HOLD');
  assert.equal(held.serviceRole, 'HOLD');
  assert.equal(held.postgresPassword, 'ROTATE_SERVER_ONLY');
  assert.equal(held.mobileCompatible, true);
  assert.equal(verifyToken(vault, anon), true);
  assert.equal(vault.current.JWT_SECRET, oldValues.JWT_SECRET);
  const blocked = planMobileCompatibleRotation({ publishedBuildsRetired: true, rollbackSet: 'jwt-only' });
  assert.equal(blocked.jwtSecret, 'HOLD');
  assert.equal(blocked.reason, 'ROLLBACK_SET_MUST_BE_ALL_FOUR');
  const ready = planMobileCompatibleRotation({ publishedBuildsRetired: true, rollbackSet: 'all-four' });
  assert.equal(ready.launch, false);
  assert.deepEqual([ready.jwtSecret, ready.anonKey, ready.serviceRole, ready.postgresPassword], ['READY', 'READY', 'READY', 'READY']);
  assert.equal(ready.dualSecret, false);
  assert.equal(vault.current.EXPO_PUBLIC_SUPABASE_ANON_KEY, oldValues.ANON_KEY);
  assert.equal(planMobileCompatibleRotation({ reason: 'compromise' }).reason, 'COMPROMISED_SECRET_ROLLBACK_FORBIDDEN');
});

test('an incomplete rotation does not change the vault', () => {
  const vault = createVault(oldValues);
  const before = vault.current.JWT_SECRET;
  assert.throws(() => rotateAll(vault, { ...nextValues, POSTGRES_PASSWORD: 'short' }), /SYNTHETIC_SECRET_INVALID:POSTGRES_PASSWORD/);
  assert.equal(vault.current.JWT_SECRET, before);
  assert.deepEqual(vault.sessions, ['session-before-rotation']);
});
