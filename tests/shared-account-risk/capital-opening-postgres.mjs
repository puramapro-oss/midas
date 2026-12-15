// Run from the repository root with node --experimental-strip-types --test tests/shared-account-risk/capital-opening-postgres.mjs
// Requires initdb and pg_ctl on PATH. Only a new, private Unix-socket cluster is used.
import assert from 'node:assert/strict';
import { privateCluster } from './private-unix-postgres.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

test('two distinct account reservations consume one locked portfolio budget', async () => {
  await privateCluster(async (admin, first, second) => {
    await admin.query(`
      CREATE SCHEMA midas;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE ROLE service_role;
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      GRANT USAGE ON SCHEMA midas TO service_role;
    `);
    for (const migration of ['20261130010000_live_execution_opening_ledger', '20261215010000_prospective_risk']) {
      await admin.query(readFileSync('supabase/migrations/' + migration + '.sql', 'utf8'));
    }
    const owner = randomUUID(), portfolio = randomUUID(), fence = randomUUID();
    const [a, b] = [randomUUID(), randomUUID()];
    await admin.query('insert into auth.users values($1)', [owner]);
    const now = "(clock_timestamp() at time zone 'UTC')::date,now(),now()+interval '5 minutes'";
    await admin.query(`insert into midas.capital_opening_portfolios values
      ($1,'demo','USD',2,'snapshot',1,1,${now},12000,10000,4,10,true,true,false)`, [portfolio]);
    for (const account of [a, b]) {
      await admin.query(`insert into midas.capital_opening_accounts values
        ($1,$2,$3,'capital','demo',$1::uuid::text,'USD',2,'id','policy','snapshot','policy-1',1,1,$4,
          ${now},10000,10000,5,7,true,true,true,false)`, [account, portfolio, owner, fence]);
    }
    await first.query('SET ROLE service_role');
    await second.query('SET ROLE service_role');
    await assert.rejects(first.query('select * from midas.capital_opening_reservations'), { code: '42501' });
    await assert.rejects(first.query('select midas.capital_opening_available(null)'), { code: '42501' });
    async function prepare(accountId, netRisk, riskRevision = '1', snapshotRevision = '1') {
      const request = {
        version: 'opening-v1', ownerId: owner, accountId, environment: 'demo', currency: 'USD', currencyDigits: '2',
        decisionId: randomUUID(), intentId: randomUUID(), idempotencyKey: randomUUID(), operation: 'openPosition',
        target: 'fixture', orderFingerprint: 'a'.repeat(64), quantity: '1', netRisk, snapshotRevision,
        riskRevision, policyRevision: 'policy-1', accountFence: fence, costEvidenceRef: 'bounded-costs',
      };
      // Independent implementation of the SQL framing in opening-v1 field order.
      const payload = Object.values(request).map(value => Buffer.byteLength(value) + ':' + value).join('');
      const fingerprint = createHash('sha256').update(payload).digest('hex');
      await admin.query(`insert into midas.capital_opening_intent_evidence values
        ($1,$2,$3,'bounded-costs','fixture',now(),now()+interval '5 minutes')`,
      [accountId, request.decisionId, fingerprint]);
      return async session => (await session.query('select midas.reserve_capital_opening($1,$2,$3,$4) as result',
        [owner, accountId, request, fingerprint])).rows[0].result;
    }
    // 100 of daily capital minus 10 realized loss and 14 existing broker risk leaves 76.
    const reserveA = await prepare(a, '50');
    const reserveB = await prepare(b, '50');
    await first.query('BEGIN');
    const reserved = await reserveA(first);
    assert.equal(reserved.created, true);
    const contender = assert.rejects(reserveB(second), /OPENING_RISK_LIMIT/);
    let waited = false;
    for (let i = 0; i < 100; i++) {
      const result = await admin.query('select $1::integer=any(pg_blocking_pids($2)) as waiting',
        [first.processID, second.processID]);
      if (result.rows[0].waiting) { waited = true; break; }
      await delay(10);
    }
    await first.query('COMMIT');
    await contender;
    assert.equal(waited, true, 'second session was blocked by the first session');
    assert.equal((await reserveA(second)).created, false);
    await assert.rejects((await prepare(b, '26.01'))(second), /OPENING_RISK_LIMIT/);
    const exact = await prepare(b, '26');
    await second.query('BEGIN');
    assert.equal((await exact(second)).created, true);
    await second.query('ROLLBACK');

    // The test only consumes a synthetic SQL reservation. No provider or transport exists here.
    const consume = async (session, account, reservation) => (await session.query(
      'select midas.consume_capital_opening($1,$2,$3,$4,$5,$6) as result',
      [owner, account, reservation.reservationId, reservation.fingerprint, reservation.riskRevision, fence])).rows[0].result;
    const pending = await (await prepare(b, '1'))(second);
    assert.equal((await consume(first, a, reserved)).winner, true);
    assert.equal((await consume(first, a, reserved)).winner, false);
    await assert.rejects(consume(second, b, pending), /OPENING_PORTFOLIO_RISK_UNPROVEN/);
    await assert.rejects((await prepare(b, '1', '2'))(second), /OPENING_PORTFOLIO_RISK_UNPROVEN/);
    await admin.query(`insert into midas.capital_opening_fill_evidence values
      ($1,'partial',$2,1,1,0.5,23,false,'partial-proof')`, [a, reserved.reservationId]);
    await first.query("select midas.reconcile_capital_opening($1,$2,'partial')", [owner, a]);
    // 23 reconciled + 27 outstanding + 1 pending still consume 51.
    await assert.rejects((await prepare(b, '25.01', '2'))(second), /OPENING_RISK_LIMIT/);
    assert.equal((await (await prepare(b, '25', '2'))(second)).created, true);
    // Two account observations now prove only 7,000 in own funds. The old
    // portfolio snapshot still says 10,000 and A alone carries 50 at risk.
    for (const [id, capital] of [[a, 1000], [b, 6000]]) {
      await admin.query(`update midas.capital_opening_accounts set current_net_credit=$2,
        snapshot_revision=snapshot_revision+1,risk_revision=risk_revision+1 where id=$1`, [id, capital]);
    }
    const revision = (await admin.query('select risk_revision::text from midas.capital_opening_accounts where id=$1', [b])).rows[0].risk_revision;
    await assert.rejects((await prepare(b, '0.01', revision, '2'))(second), /OPENING_RISK_LIMIT/);
    for (const [table, revision, id] of [
      ['accounts', 'risk_revision', a], ['portfolios', 'lock_revision', portfolio],
    ]) {
      await assert.rejects(admin.query(`update midas.capital_opening_${table} set ${revision}=${revision}+1,
        snapshot_revision=snapshot_revision+1,midnight_net_credit=20000 where id=$1`, [id]), /OPENING_DAY_REFERENCE_IMMUTABLE/);
    }
  });
});
