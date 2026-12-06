import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  ISOLATED_DASHBOARD_EMAIL,
  ISOLATED_DASHBOARD_TOKEN,
  isolatedBearerMatches,
  isolatedFixtureEnabled,
  isolatedLoopbackHost,
  isolatedUserResponse,
} from './isolated-session.ts';

const enabled = { MIDAS_E2E_ISOLATED: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://127.0.0.1:4612' };

test('the isolated dashboard user is not a super admin and the token is not a JWT', () => {
  const source = fs.readFileSync(new URL('../../types/database.ts', import.meta.url), 'utf8');
  const email = source.match(/SUPER_ADMIN_EMAIL = '([^']+)'/)?.[1];
  assert.equal(email, 'purama.pro@gmail.com');
  assert.notEqual(ISOLATED_DASHBOARD_EMAIL, email);
  assert.equal(ISOLATED_DASHBOARD_TOKEN.includes('eyJ'), false);
  assert.equal(ISOLATED_DASHBOARD_EMAIL.includes('@'), true);
});

test('the fixture user is returned only for the loopback flag, host, and exact bearer', () => {
  assert.equal(isolatedFixtureEnabled(enabled), true);
  assert.equal(isolatedFixtureEnabled({ ...enabled, MIDAS_E2E_ISOLATED: '0' }), false);
  assert.equal(isolatedFixtureEnabled({ NEXT_PUBLIC_SUPABASE_URL: 'https://127.0.0.1:4612' }), true);
  assert.equal(isolatedFixtureEnabled({ NEXT_PUBLIC_SUPABASE_URL: 'https://auth.purama.dev' }), false);
  assert.equal(isolatedFixtureEnabled({ MIDAS_E2E_ISOLATED: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://auth.purama.dev' }), false);
  assert.equal(isolatedLoopbackHost('127.0.0.1:4612'), true);
  assert.equal(isolatedLoopbackHost('127.0.0.1:4611'), true);
  assert.equal(isolatedLoopbackHost('midas.purama.dev'), false);
  assert.equal(isolatedBearerMatches(`Bearer ${ISOLATED_DASHBOARD_TOKEN}`), true);
  assert.equal(isolatedBearerMatches('Bearer eyJhbGciOiJub25lIn0.e30.sig'), false);
  assert.equal(isolatedBearerMatches('Bearer isolated-dashboard-session-wrong'), false);
  const user = isolatedUserResponse({
    enabled: true,
    host: '127.0.0.1:4612',
    authorization: `Bearer ${ISOLATED_DASHBOARD_TOKEN}`,
  });
  assert.equal(user?.email, ISOLATED_DASHBOARD_EMAIL);
  for (const input of [
    { enabled: false, host: '127.0.0.1:4612', authorization: `Bearer ${ISOLATED_DASHBOARD_TOKEN}` },
    { enabled: true, host: 'midas.purama.dev', authorization: `Bearer ${ISOLATED_DASHBOARD_TOKEN}` },
    { enabled: true, host: '127.0.0.1:4612', authorization: 'Bearer isolated-dashboard-session-wrong' },
    { enabled: true, host: '127.0.0.1:4612', authorization: null },
  ]) {
    assert.equal(isolatedUserResponse(input), null);
  }
});
