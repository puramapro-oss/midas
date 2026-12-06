#!/usr/bin/env node
// Actual MIDAS SQL on a private PGlite PostgreSQL engine. No provider I/O.
// This is not native PostgreSQL concurrency or WAL/crash qualification.
import assert from 'node:assert/strict';
import { mkdtemp, chmod, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { PGlite } from '../../../tests/paper/node_modules/@electric-sql/pglite/dist/index.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const HERE = fileURLToPath(new URL('.', import.meta.url));
const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const migrations = [
  '20261016020000_live_execution_foundation.sql',
  '20261016040000_live_partial_fill_deltas.sql',
  '20261016050000_live_provider_position_ids.sql',
  '20261017101500_live_account_admission.sql',
  '20261020140000_live_approval_existing_consent.sql',
];
const extraMigrations = process.argv.slice(2);
for (const name of extraMigrations) {
  if (!/^\d{14}_[a-z0-9_]+\.sql$/.test(name)) throw new Error('MIGRATION_PATH_NOT_ALLOWED');
}
let networkCalls = 0;
globalThis.fetch = async () => { networkCalls++; throw new Error('NETWORK_FORBIDDEN'); };
const directory = await mkdtemp(join(tmpdir(), 'midas-t1-pglite-private-'));
await chmod(directory, 0o700);
const data = join(directory, 'data');
const results = [], sources = [];
let db;
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const value = (key, change = {}) => ({
  idempotencyKey: key, ownerId: OWNER, credentialOwnerId: OWNER, provider: 'metaapi',
  symbol: 'ETHUSD', side: 'buy', type: 'market', quantity: 0.01,
  stopLoss: 2390, takeProfit: 2420, expectedPrice: 2400, operation: 'open', ...change,
});
const keyFor = intent => `${intent.ownerId}:${intent.provider}:${intent.idempotencyKey}`;
const receipt = (order, position, quantity, fees, status = 'partially_filled') => ({
  providerOrderId: order, providerPositionId: position, clientOrderId: 'synthetic-fixture',
  status, filledQuantity: quantity, averagePrice: 2400, fees, observedAt: 1000,
});
const revision = async (owner = OWNER, provider = 'metaapi') =>
  (await one('SELECT midas.live_execution_revision($1,$2) AS revision', [owner, provider])).revision;
async function prepare(intent, expectedRevision) {
  const rev = expectedRevision ?? await revision(intent.ownerId, intent.provider);
  return (await one(`SELECT midas.prepare_live_execution_intent_guarded($1,$2,$3,NULL,$4,$5::jsonb,$6) AS result`,
    [keyFor(intent), intent.ownerId, intent.provider, intent.idempotencyKey, JSON.stringify(intent), rev])).result;
}
const mark = async (key, state, observed) => (await one(
  'SELECT midas.mark_live_execution_intent($1,$2,$3::jsonb) AS result',
  [key, state, observed === null ? null : JSON.stringify(observed)])).result;
const position = async () => one(
  'SELECT signed_quantity::float8 AS quantity,fees_today::float8 AS fees,provider_position_id AS position FROM midas.live_positions WHERE user_id=$1 AND provider=$2',
  [OWNER, 'metaapi']);
async function snapshot() {
  return one(`SELECT
    (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY durable_key),'[]') FROM midas.live_execution_intents i) AS intents,
    (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]') FROM midas.live_execution_events e) AS events,
    (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY user_id,provider,symbol),'[]') FROM midas.live_positions p) AS positions,
    (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY user_id,provider,risk_day),'[]') FROM midas.live_daily_risk r) AS risk`);
}
async function check(name, fn) {
  try { const evidence = await fn(); results.push({ name, status: 'PASS', evidence: evidence ?? {} }); }
  catch (error) { results.push({ name, status: 'FAIL', error: String(error.message), code: error.code ?? null }); }
}
async function readonlyProbe(fn) {
  await db.exec('BEGIN');
  try { return await fn(); }
  finally { await db.exec('ROLLBACK'); }
}
const intent = value('synthetic-open-0001');
const key = keyFor(intent);
let fatal = null, version = null;
try {
  db = await PGlite.create(data, { relaxedDurability: false });
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA midas;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.role',true),'') $$;
    CREATE TABLE midas.broker_connections(id uuid PRIMARY KEY, validation_state text, permissions text[]);
    GRANT USAGE ON SCHEMA auth,midas TO anon,authenticated,service_role;`);
  for (const name of [...migrations, ...extraMigrations]) {
    const path = resolve(ROOT, 'supabase/migrations', name);
    const bytes = await readFile(path);
    sources.push({ path: `supabase/migrations/${name}`, sha256: createHash('sha256').update(bytes).digest('hex') });
    await db.exec(bytes.toString());
  }
  await q('INSERT INTO auth.users VALUES ($1),($2)', [OWNER, OTHER]);
  version = await one('SELECT version() AS version,current_setting($1) AS fsync', ['fsync']);
  await check('actual_migrations_apply_without_substitution', async () => {
    assert.match(version.version, /PostgreSQL/); return { ...version, migrationCount: sources.length };
  });
  await check('service_rpcs_and_internal_fill_denied_to_browser_roles', async () => {
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`SET ROLE ${role}`);
      try {
        await assert.rejects(prepare(intent, '0'), /permission denied/);
        await assert.rejects(q('SELECT midas.mark_live_execution_intent($1,$2,NULL)', [key, 'confirmed']), /permission denied/);
        await assert.rejects(q('SELECT midas.apply_live_execution_fill($1)', [key]), /permission denied/);
      } finally { await db.exec('RESET ROLE'); }
    }
    await db.exec('SET ROLE service_role');
    try { await assert.rejects(q('SELECT midas.apply_live_execution_fill($1)', [key]), /permission denied/); }
    finally { await db.exec('RESET ROLE'); }
  });
  await check('guarded_prepare_inserts_once', async () => {
    const result = await prepare(intent); assert.equal(result.inserted, true); return result;
  });
  await check('stale_account_revision_rejected_without_mutation', async () => {
    const before = await snapshot();
    await assert.rejects(prepare(value('synthetic-stale-0002'), '0'), /RISK_SNAPSHOT_STALE/);
    assert.deepEqual(await snapshot(), before);
  });
  await check('payload_change_under_same_idempotency_key_rejected', async () => {
    await assert.rejects(prepare({ ...intent, quantity: 0.02 }), /idempotency key payload mismatch/);
  });
  await check('partial_fill_accounts_quantity_position_and_cost_once', async () => {
    await mark(key, 'submitted', receipt('order-1', 'position-1', 0.005, 0.01));
    const observed = await position();
    assert.deepEqual(observed, { quantity: 0.005, fees: 0.01, position: 'position-1' }); return observed;
  });
  await check('clean_embedded_close_and_reopen_preserves_committed_ledger', async () => {
    const before = await snapshot();
    await db.close(); db = await PGlite.create(data, { relaxedDurability: false });
    assert.deepEqual(await snapshot(), before);
    return { shutdown: 'clean', nativeCrashQualified: false };
  });
  await check('replay_after_reopen_does_not_insert_or_double_fill', async () => {
    assert.equal((await prepare(intent)).inserted, false);
    await mark(key, 'submitted', receipt('order-1', 'position-1', 0.005, 0.01));
    await mark(key, 'submitted', receipt('order-1', 'position-1', 0.005, 0.01));
    assert.deepEqual(await position(), { quantity: 0.005, fees: 0.01, position: 'position-1' });
  });
  await check('unresolved_account_blocks_a_new_intent', async () => {
    await assert.rejects(prepare(value('synthetic-unresolved-0003')), /LIVE_ACCOUNT_UNRESOLVED/);
  });
  await check('canceled_remainder_preserves_racing_partial_fill', async () => {
    await mark(key, 'canceled', receipt('order-1', 'position-1', 0.006, 0.012, 'canceled'));
    const observed = await position();
    assert.deepEqual(observed, { quantity: 0.006, fees: 0.012, position: 'position-1' }); return observed;
  });
  await check('regressed_fill_rolls_back_event_and_intent_atomically', async () => {
    const before = await snapshot();
    await assert.rejects(mark(key, 'canceled', receipt('order-1', 'position-1', 0.005, 0.01, 'canceled')), /cumulative fill regressed/);
    assert.deepEqual(await snapshot(), before);
  });
  await check('other_user_rls_hides_positions_intents_events_and_risk', async () => {
    await db.exec('SET ROLE authenticated');
    try {
      await q("SELECT set_config('request.jwt.claim.sub',$1,false)", [OTHER]);
      for (const table of ['live_positions', 'live_execution_intents', 'live_execution_events', 'live_daily_risk']) {
        assert.equal((await one(`SELECT count(*)::int AS count FROM midas.${table}`)).count, 0);
      }
      await q("SELECT set_config('request.jwt.claim.sub',$1,false)", [OWNER]);
      assert.equal((await one('SELECT count(*)::int AS count FROM midas.live_positions')).count, 1);
    } finally { await db.exec('RESET ROLE'); }
  });
  await check('audit_events_reject_update_and_delete', async () => {
    await assert.rejects(q("UPDATE midas.live_execution_events SET state='confirmed' WHERE id=1"), /immutable/);
    await assert.rejects(q('DELETE FROM midas.live_execution_events WHERE id=1'), /immutable/);
  });
  await check('failed_event_insert_rolls_back_prepared_intent', async () => {
    const before = await snapshot();
    await db.exec(`CREATE FUNCTION midas.fixture_reject_event() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'fixture injected event failure'; END $$;
      CREATE TRIGGER fixture_reject_event BEFORE INSERT ON midas.live_execution_events
      FOR EACH ROW EXECUTE FUNCTION midas.fixture_reject_event();`);
    try {
      await assert.rejects(prepare(value('synthetic-rollback-0004', { ownerId: OTHER, credentialOwnerId: OTHER })), /fixture injected event failure/);
      assert.deepEqual(await snapshot(), before);
    } finally { await db.exec('DROP TRIGGER fixture_reject_event ON midas.live_execution_events; DROP FUNCTION midas.fixture_reject_event();'); }
  });
  await check('cross_owner_credentials_rejected_before_journal', async () => {
    const before = await snapshot();
    await assert.rejects(prepare(value('synthetic-cross-0005', { credentialOwnerId: OTHER })), /invalid live account scope/);
    assert.deepEqual(await snapshot(), before);
  });
  await check('final_intent_cannot_return_to_submitted', async () => {
    const before = await snapshot();
    await assert.rejects(mark(key, 'submitted', null), /final live intent cannot transition/);
    assert.deepEqual(await snapshot(), before);
  });
  await check('approval_rpc_cannot_manufacture_missing_consent', async () => {
    await q("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await assert.rejects(q('SELECT midas.approve_live_trading_authorization($1,$2,NULL,$3,$4,now(),$5)',
      [OTHER, 'metaapi', 'system', 'synthetic-only-v1', 'synthetic-only-not-a-mandate']), /existing pending consent required/);
    assert.equal((await one('SELECT count(*)::int AS count FROM midas.live_trading_authorizations')).count, 0);
    await q("SELECT set_config('request.jwt.claim.role','',false)");
  });
  await check('distinct_mt4_tickets_never_merge_into_one_position', async () => {
    const outcome = await readonlyProbe(async () => {
      const before = await position(); let rejected = false;
      try {
        const next = value('synthetic-same-symbol-0006');
        await prepare(next); await mark(keyFor(next), 'confirmed', receipt('order-2', 'position-2', 0.01, 0.02, 'filled'));
      } catch (error) { rejected = true; return { rejected, error: String(error.message) }; }
      return { rejected, before, after: await position() };
    });
    assert.equal(outcome.rejected, true, JSON.stringify(outcome)); return outcome;
  });
  await check('existing_receipt_cannot_replace_provider_order_identity', async () => {
    const outcome = await readonlyProbe(async () => {
      let rejected = false;
      try { await mark(key, 'canceled', receipt('foreign-order', 'foreign-position', 0.006, 0.012, 'canceled')); }
      catch (error) { rejected = true; return { rejected, error: String(error.message) }; }
      return { rejected, stored: await one('SELECT provider_order_id FROM midas.live_execution_intents WHERE durable_key=$1', [key]) };
    });
    assert.equal(outcome.rejected, true, JSON.stringify(outcome)); return outcome;
  });
  await check('financial_position_not_reduced_by_unsupported_modify_operation', async () => {
    const outcome = await readonlyProbe(async () => {
      let rejected = false; const before = await position();
      try {
        const next = value('synthetic-modify-0007', { operation: 'modify', side: 'sell', quantity: 0.001 });
        await prepare(next); await mark(keyFor(next), 'confirmed', receipt('modify-order', 'position-1', 0.001, 0, 'filled'));
      } catch (error) { rejected = true; return { rejected, error: String(error.message) }; }
      return { rejected, before, after: await position() };
    });
    assert.equal(outcome.rejected, true, JSON.stringify(outcome)); return outcome;
  });
  await check('test_run_uses_no_network', async () => { assert.equal(networkCalls, 0); });
} catch (error) {
  fatal = { message: String(error.message), code: error.code ?? null };
} finally {
  if (db && !db.closed) await db.close();
  const report = {
    timestampUtc: new Date().toISOString(), mode: 'private_embedded_postgresql_pglite',
    pgliteVersion: '0.5.8', version, dataDirectory: directory,
    sourceMigrations: sources, tests: results,
    passed: results.filter(r => r.status === 'PASS').length,
    failed: results.filter(r => r.status === 'FAIL').length,
    status: fatal ? 'BLOCKED' : results.some(r => r.status === 'FAIL') ? 'FAIL' : 'PASS',
    fatal, networkCalls, financialOrders: 0, keysUsed: 0, productionChanged: false,
    nativeWalCrashQualified: false, nativeMultiSessionConcurrencyQualified: false,
    cleanedUp: { engineClosed: Boolean(db?.closed), privateSyntheticDataRetained: true },
  };
  const out = join(HERE, extraMigrations.length ? 'sql-qualification-extra.json' : 'sql-qualification.json');
  await writeFile(out, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = fatal ? 2 : report.failed ? 1 : 0;
}
