import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { startBackend } from './backend.mjs';
import { historyOracleSql } from './history-fixture.mjs';

let backend; let sessions;
before(async () => {
  backend = await startBackend({ authDirectory: process.env.MIDAS_AUTH_DIRECTORY, applyCorrections: false, portSet: 'secondary' });
  sessions = [];
  for (const user of backend.users) {
    const result = await backend.request('/auth/v1/token?grant_type=password', { body: { email: user.email, password: user.password } });
    assert.equal(result.status, 200, 'Real password login');
    assert.equal(result.body.user.id, user.id);
    sessions.push(result.body);
  }
});
after(async () => { await backend?.stop(); });

test('reproduces 008 missing billing column; additive correction preserves normal profile updates', async () => {
  const request = () => backend.request(`/rest/v1/profiles?id=eq.${backend.users[0].id}`, {
    token: sessions[0].access_token, method: 'PATCH', body: { full_name: 'Synthetic A' },
  });
  const before = await request();
  assert.equal(before.status, 400); assert.equal(before.body.code, '42703');
  await backend.admin.query(await readFile(new URL('../../supabase/migrations/20261013010000_authenticated_permissions.sql', import.meta.url), 'utf8'));
  await backend.admin.query("NOTIFY pgrst, 'reload schema'");
  // NOTIFY is asynchronous: do not mistake a stale schema cache for a denial.
  const deadline = Date.now() + 5000;
  let ready = false;
  while (!ready && Date.now() < deadline) {
    const schema = await backend.request('/rest/v1/', { token: backend.serviceKey, headers: { 'Accept-Profile': 'midas' } });
    ready = Boolean(schema.body?.paths?.['/rpc/create_collective_mission'] && schema.body?.paths?.['/rpc/persist_mission_transition']);
    if (!ready) await delay(50);
  }
  assert.equal(ready, true, 'PostgREST must expose the corrected schema');
  assert.equal((await request()).status, 204);
});

test('PostgreSQL oracle matches A/B mixed gross/net fixtures exactly', async () => {
  for (const [index, expected] of [backend.fixture.expected.A, backend.fixture.expected.B].entries()) {
    const { rows: [row] } = await backend.admin.query(historyOracleSql, [backend.users[index].id, '2026-10-01', '2026-10-12']);
    assert.equal(row.count, expected.count);
    assert.equal(Number(row.gross_pnl), expected.grossPnl);
    assert.equal(Number(row.fees), expected.fees);
    assert.equal(Number(row.net_pnl), expected.netPnl);
  }
});

test('real JWT and PostgREST RLS isolate A/B; anonymous access sees no private row', async () => {
  for (const index of [0, 1]) {
    const own = await backend.request('/rest/v1/trades?select=id,user_id', { token: sessions[index].access_token });
    assert.equal(own.status, 200); assert.equal(own.body.length, index ? 2 : 120);
    assert.ok(own.body.every(row => row.user_id === backend.users[index].id));
    const other = await backend.request(`/rest/v1/trades?user_id=eq.${backend.users[1 - index].id}`, { token: sessions[index].access_token });
    assert.deepEqual(other.body, []);
  }
  assert.deepEqual((await backend.request('/rest/v1/trades')).body, []);
});

test('read-only broker credentials are RPC-only, tenant-isolated and revocable with append-only audit', async () => {
  const headers = { 'Content-Profile': 'midas', 'Accept-Profile': 'midas' };
  const direct = await backend.request('/rest/v1/broker_connections', { token: sessions[0].access_token, headers, body: {
    user_id: backend.users[0].id, provider: 'binance', environment: 'testnet', label: 'forbidden',
    identifier_encrypted: 'plaintext', identifier_iv: 'plaintext', secret_encrypted: 'plaintext', secret_iv: 'plaintext',
  } });
  assert.equal(direct.status, 403);

  const store = (index, provider, environment, platform = null) => backend.request('/rest/v1/rpc/store_broker_connection', {
    token: sessions[index].access_token, headers, body: { p_provider: provider, p_environment: environment,
      p_platform: platform, p_label: `fixture-${index}`, p_region: provider === 'metaapi' ? 'new-york' : null,
      p_identifier_encrypted: `cipher-id-${index}`, p_identifier_iv: `iv-id-${index}`,
      p_secret_encrypted: `cipher-secret-${index}`, p_secret_iv: `iv-secret-${index}` },
  });
  const a = await store(0, 'binance', 'testnet'); const b = await store(1, 'metaapi', 'demo', 'mt5');
  assert.equal(a.status, 200, JSON.stringify(a.body)); assert.equal(b.status, 200, JSON.stringify(b.body));

  const ownA = await backend.request('/rest/v1/broker_connections?select=id,user_id,provider,permissions', { token: sessions[0].access_token, headers });
  const ownB = await backend.request('/rest/v1/broker_connections?select=id,user_id,provider,permissions', { token: sessions[1].access_token, headers });
  assert.deepEqual(ownA.body.map(row => [row.user_id, row.provider, row.permissions]), [[backend.users[0].id, 'binance', ['read']]]);
  assert.deepEqual(ownB.body.map(row => [row.user_id, row.provider, row.permissions]), [[backend.users[1].id, 'metaapi', ['read']]]);
  const secretProjection = await backend.request('/rest/v1/broker_connections?select=secret_encrypted', { token: sessions[0].access_token, headers });
  assert.equal(secretProjection.status, 403);

  const forbidden = await backend.request('/rest/v1/rpc/revoke_broker_connection', { token: sessions[0].access_token, headers, body: { p_id: b.body } });
  assert.equal(forbidden.status, 200); assert.equal(forbidden.body, false);
  const revoked = await backend.request('/rest/v1/rpc/revoke_broker_connection', { token: sessions[0].access_token, headers, body: { p_id: a.body } });
  assert.equal(revoked.status, 200); assert.equal(revoked.body, true);
  assert.deepEqual((await backend.request('/rest/v1/broker_connections?select=id,provider', { token: sessions[0].access_token, headers })).body, []);
  const audit = await backend.request('/rest/v1/broker_connection_audit?select=user_id,provider,action,outcome,metadata&order=occurred_at', {
    token: sessions[0].access_token, headers,
  });
  assert.deepEqual(audit.body.map(row => row.action), ['validated', 'revoked']);
  assert.ok(audit.body.every(row => row.user_id === backend.users[0].id && JSON.stringify(row.metadata) === '{}'));
  const mutateAudit = await backend.request('/rest/v1/broker_connection_audit', { token: sessions[0].access_token, headers, method: 'DELETE' });
  assert.equal(mutateAudit.status, 403);
});

test('profile billing/role escalation denied; owner deletion and trade mutations have no effect', async () => {
  const token = sessions[0].access_token; const id = backend.users[0].id;
  for (const body of [{ role: 'super_admin' }, { plan: 'ultra' }, { stripe_customer_id: 'synthetic-untrusted' }]) {
    const response = await backend.request(`/rest/v1/profiles?id=eq.${id}`, { token, method: 'PATCH', body });
    assert.equal(response.status, 403); assert.equal(response.body.code, '42501');
  }
  const midasEscalation = await backend.request(`/rest/v1/profiles?id=eq.${id}`, {
    token, method: 'PATCH', body: { role: 'super_admin' },
    headers: { 'Accept-Profile': 'midas', 'Content-Profile': 'midas' },
  });
  assert.equal(midasEscalation.status, 403); assert.equal(midasEscalation.body.code, '42501');
  await backend.request(`/rest/v1/profiles?id=eq.${id}`, { token, method: 'DELETE' });
  assert.equal((await backend.request('/rest/v1/profiles', { token })).body.length, 1);
  await backend.request('/rest/v1/trades', { token, method: 'DELETE' });
  await backend.request('/rest/v1/trades', { token, method: 'PATCH', body: { pnl: 999999 } });
  const { rows: [row] } = await backend.admin.query(historyOracleSql, [id, '2026-10-01', '2026-10-12']);
  assert.equal(row.count, 120); assert.equal(Number(row.net_pnl), 960);
  assert.equal((await backend.request('/rest/v1/rpc/set_kill_switch', { token, body: { p_halted: true, p_reason: 'untrusted' } })).status, 403);
});

test('mission creation and CAS preserve metadata and deny direct authenticated RPC', async () => {
  const id = randomUUID(); const organizer = backend.users[0].id;
  const args = { p_id: id, p_organizer: organizer, p_title: 'Synthetic authorized mission', p_description: 'Preserve this description', p_min: 2, p_max: 2 };
  const headers = { 'Content-Profile': 'midas', 'Accept-Profile': 'midas' };
  assert.equal((await backend.request('/rest/v1/rpc/create_collective_mission', { token: sessions[0].access_token, headers, body: args })).status, 403);
  assert.equal((await backend.request('/rest/v1/rpc/create_collective_mission', { token: backend.serviceKey, headers, body: args })).status, 204);
  const expected = { status: 'ouverte', minParticipants: 2, maxParticipants: 2, participantIds: [organizer] };
  const next = { ...expected, status: 'prete', participantIds: backend.users.map(user => user.id) };
  const transition = { p_id: id, p_expected: expected, p_next: next };
  assert.equal((await backend.request('/rest/v1/rpc/persist_mission_transition', { token: sessions[0].access_token, headers, body: transition })).status, 403);
  const results = await Promise.all([1, 2].map(() => backend.request('/rest/v1/rpc/persist_mission_transition', { token: backend.serviceKey, headers, body: transition })));
  assert.deepEqual(results.map(result => result.status), [200, 200]);
  assert.deepEqual(results.map(result => result.body).sort(), [false, true]);
  const { rows: [row] } = await backend.admin.query('SELECT * FROM midas.missions_collectives WHERE id=$1', [id]);
  assert.equal(row.organizer_id, organizer); assert.equal(row.title, args.p_title); assert.equal(row.description, args.p_description);
  assert.equal(row.status, 'prete');
});

test('mission transaction rolls back a forced participant insertion failure', async () => {
  const id = randomUUID();
  await backend.admin.query(`CREATE FUNCTION midas.reject_fixture_participant() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$;
    CREATE TRIGGER reject_fixture_participant BEFORE INSERT ON midas.missions_collectives_participants FOR EACH ROW EXECUTE FUNCTION midas.reject_fixture_participant()`);
  try {
    await assert.rejects(backend.admin.query('SELECT midas.create_collective_mission($1,$2,$3,$4,2,3)', [id, backend.users[0].id, 'Rollback fixture', 'No partial row']));
    assert.equal((await backend.admin.query('SELECT count(*)::int AS n FROM midas.missions_collectives WHERE id=$1', [id])).rows[0].n, 0);
  } finally { await backend.admin.query('DROP TRIGGER reject_fixture_participant ON midas.missions_collectives_participants; DROP FUNCTION midas.reject_fixture_participant()'); }
});

test('real expiry denies JWT, refresh restores access, then server logout invalidates refresh', { timeout: 180000 }, async () => {
  // No mocked clock or fabricated expired token: wait for GoTrue's issued JWT.
  // PostgREST allows 30 seconds of clock skew; assert rejection beyond that window.
  // https://docs.postgrest.org/en/latest/references/auth.html#time-based-claims-validation
  const expiry = JSON.parse(Buffer.from(sessions[1].access_token.split('.')[1], 'base64url').toString()).exp * 1000;
  const wait = Math.max(0, expiry + 32000 - Date.now());
  assert.ok(wait < 155000); await delay(wait);
  assert.equal((await backend.request('/rest/v1/trades', { token: sessions[1].access_token })).status, 401);
  const rotated = await backend.request('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: sessions[1].refresh_token } });
  assert.equal(rotated.status, 200); assert.equal(rotated.body.user.id, backend.users[1].id);
  assert.equal((await backend.request('/rest/v1/trades', { token: rotated.body.access_token })).body.length, 2);
  const logout = await backend.request('/auth/v1/logout', { token: rotated.body.access_token, method: 'POST' });
  assert.equal(logout.status, 204);
  const rejected = await backend.request('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: rotated.body.refresh_token } });
  assert.equal(rejected.status, 400);
  assert.ok(['refresh_token_not_found', 'refresh_token_already_used'].includes(rejected.body.error_code));
});
