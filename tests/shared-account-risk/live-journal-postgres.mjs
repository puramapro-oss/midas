import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { privateCluster } from './private-unix-postgres.mjs';

test('live journal keeps the original broker account bound through replay and recovery', async () => {
  await privateCluster(async (admin, service, titular) => {
    await admin.query(`
      CREATE SCHEMA midas;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$SELECT nullif(current_setting('fixture.uid',true),'')::uuid$$;
      CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
        $$SELECT current_setting('fixture.role',true)$$;
      CREATE TABLE midas.broker_connections(id uuid PRIMARY KEY,user_id uuid,provider text,
        identifier_encrypted text,identifier_iv text,secret_encrypted text,secret_iv text);
      CREATE ROLE service_role;
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      GRANT USAGE ON SCHEMA midas TO service_role,authenticated;
      ALTER TABLE midas.broker_connections ADD COLUMN validation_state text, ADD COLUMN permissions text[];
    `);
    for (const migration of ['20261016020000_live_execution_foundation', '20261017101500_live_account_admission',
      '20261020140000_live_approval_existing_consent', '20261020190000_live_execution_identity_guards',
      '20261215020000_live_journal_connection_binding']) {
      await admin.query(readFileSync(`supabase/migrations/${migration}.sql`, 'utf8'));
    }
    const owner = randomUUID(), a = randomUUID(), b = randomUUID();
    await admin.query('insert into auth.users values($1)', [owner]);
    await admin.query("insert into midas.broker_connections(id,user_id,provider) values($1,$3,'kraken'),($2,$3,'kraken')", [a, b, owner]);
    await service.query('SET ROLE service_role');
    await service.query('select set_config($1,$2,false)', ['fixture.role', 'service_role']);
    const intent = { ownerId: owner, credentialOwnerId: owner, provider: 'kraken', operation: 'close' };
    const key = `${owner}:kraken:test-key-01`;
    const args = [key, owner, 'kraken', a, 'test-key-01', intent];
    const prepare = async (connection = a, requested = intent) => (await service.query(
      'select midas.prepare_live_execution_intent_guarded($1,$2,$3,$4,$5,$6,$7) as result',
      [key, owner, 'kraken', connection, 'test-key-01', requested, '0'])).rows[0].result;
    await assert.rejects(service.query('select midas.prepare_live_execution_intent($1,$2,$3,$4,$5,$6)', args), { code: '42501' });
    const replaceConnection = () => admin.query("update midas.broker_connections set identifier_encrypted='replacement-fixture' where id=$1", [a]);
    const first = await prepare();
    assert.equal(first.inserted, true);
    await assert.rejects(replaceConnection(), /KRAKEN_CONNECTION_PINNED/);
    assert.equal((await prepare()).inserted, false);
    await assert.rejects(prepare(b), { code: '23505' });
    await assert.rejects(prepare(null), { code: '23505' });
    await assert.rejects(prepare(a, { ...intent, operation: 'open' }), { code: '23505' });
    const mark = async (state, receipt) => (await service.query(
      'select midas.mark_live_execution_intent($1,$2,$3) as result', [key, state, receipt])).rows[0].result;
    assert.equal((await mark('submitted', { providerOrderId: 'original-kraken-id' })).providerOrderId, 'original-kraken-id');
    assert.equal((await mark('unknown', null)).providerOrderId, 'original-kraken-id');
    await assert.rejects(mark('submitted', { providerOrderId: 'different-kraken-id' }), /PROVIDER_ORDER_MISMATCH/);
    const replay = await prepare();
    assert.equal(replay.inserted, false);
    assert.equal(replay.record.state, 'unknown');
    assert.equal(replay.record.providerOrderId, 'original-kraken-id');
    await assert.rejects(prepare(b), { code: '23505' });

    await mark('canceled', { providerOrderId: 'original-kraken-id', filledQuantity: 0 });
    await admin.query("update midas.broker_connections set validation_state='verified_live',permissions='{read,trade}' where id=$1", [a]);
    await titular.query('SET ROLE authenticated');
    await titular.query('select set_config($1,$2,false)', ['fixture.uid', owner]);
    await titular.query('BEGIN');
    assert.ok((await titular.query("select midas.request_live_trading_authorization('kraken',$1,'fixture') as id", [a])).rows[0].id);
    await admin.query("set lock_timeout='100ms'");
    await assert.rejects(replaceConnection(), { code: '55P03' });
    await titular.query('COMMIT');
    await assert.rejects(replaceConnection(), /KRAKEN_CONNECTION_PINNED/);
    const consent = (await admin.query('select id,consented_at::text from midas.live_trading_authorizations')).rows[0];
    const approve = `select midas.approve_live_trading_authorization($1,'kraken',$2,'user',$3,$4,'fixture:approval') as id`;
    await assert.rejects(titular.query(approve, [owner, a, 'fixture', consent.consented_at]), { code: '42501' });
    await assert.rejects(service.query(approve, [owner, a, 'other-version', consent.consented_at]), { code: '42501' });
    const servicePid = (await service.query('select pg_backend_pid() as pid')).rows[0].pid;
    await admin.query('BEGIN');
    await admin.query('select id from midas.broker_connections where id=$1 for update', [a]);
    const approving = service.query(approve, [owner, a, 'fixture', consent.consented_at]);
    try {
      let blockers = [];
      for (let attempt = 0; attempt < 50 && !blockers.length; attempt++) {
        blockers = (await admin.query('select pg_blocking_pids($1) as pids', [servicePid])).rows[0].pids;
        if (!blockers.length) await wait(20);
      }
      assert.equal(blockers.length, 1);
      await admin.query('select id from midas.live_trading_authorizations where id=$1 for update nowait', [consent.id]);
    } finally {
      await admin.query('ROLLBACK');
      assert.equal((await approving).rows[0].id, consent.id);
    }
    await assert.rejects(replaceConnection(), /KRAKEN_CONNECTION_PINNED/);
    assert.equal((await service.query('select midas.revoke_live_trading_authorization($1,$2) as revoked',
      [owner, 'kraken'])).rows[0].revoked, true);
    const mandate = (await admin.query('select status,approval_ref,revoked_at from midas.live_trading_authorizations')).rows[0];
    assert.equal(mandate.status, 'revoked');
    assert.ok(mandate.revoked_at);
    assert.equal((await prepare()).record.providerOrderId, 'original-kraken-id');
    await admin.query(`insert into midas.live_positions(user_id,provider,symbol,signed_quantity,average_entry)
      values($1,'kraken','BTC/USD',1,50000)`, [owner]);
    await assert.rejects(replaceConnection(), /KRAKEN_CONNECTION_PINNED/);
    await admin.query("delete from midas.live_positions where user_id=$1 and provider='kraken'", [owner]);
    assert.equal((await replaceConnection()).rowCount, 1);
    assert.equal((await prepare()).record.state, 'canceled');
  });
});
