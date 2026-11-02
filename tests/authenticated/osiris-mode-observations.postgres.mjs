import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const psql = process.env.MIDAS_OSIRIS_PSQL;
const port = process.env.MIDAS_OSIRIS_TEST_PG_PORT;
const database = process.env.MIDAS_OSIRIS_TEST_DATABASE;
const user = process.env.MIDAS_OSIRIS_TEST_PG_USER;
let cases = 0;
function assertSqlOutcome(result, expected, errorPattern = /ERROR:/) {
  assert.equal(result.error, undefined, `psql process error: ${result.error?.message ?? 'unknown'}`);
  assert.equal(Number.isInteger(result.status), true, 'psql must report a numeric exit status');
  if (expected === 0) assert.equal(result.status, 0, result.stderr || 'SQL failed without stderr');
  else {
    assert.notEqual(result.status, 0, 'SQL unexpectedly succeeded');
    assert.match(result.stderr, errorPattern, 'expected the specific PostgreSQL rejection');
  }
}
assert.doesNotThrow(() => assertSqlOutcome({ status: 0, stderr: '', error: undefined }, 0));
assert.doesNotThrow(() => assertSqlOutcome({ status: 1, stderr: 'ERROR:  42501: permission denied for table x', error: undefined }, 1, /ERROR:\s+42501:/));
assert.throws(() => assertSqlOutcome({ status: 0, stderr: '', error: undefined }, 1), /unexpectedly succeeded/);
assert.throws(() => assertSqlOutcome({ status: null, stderr: 'spawn failed', error: undefined }, 1), /numeric exit status/);
assert.throws(() => assertSqlOutcome({ status: 1, stderr: 'ERROR:  42501: permission denied', error: undefined }, 1, /ERROR:\s+23514:/), /specific PostgreSQL rejection/);
if (process.argv.includes('--self-test')) {
  console.log('T07_SQL_OUTCOME_SELF_TEST=PASS');
  process.exit(0);
}
assert.ok(psql?.startsWith('/')); assert.match(port ?? '', /^\d+$/); assert.equal(database, 'midas_osiris_t07'); assert.equal(user, 'midas_t07');
const migration = await readFile(path.join(root, 'supabase/migrations/20261028120000_osiris_mode_observations.sql'), 'utf8');
const provenanceMigration = await readFile(path.join(root, 'supabase/migrations/20261102010000_osiris_input_provenance.sql'), 'utf8');
const args = ['-X','-q','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-h','127.0.0.1','-p',port,'-U',user,'-d',database,'-At'];
function sql(input, expected = 0, errorPattern = /ERROR:/) {
  const result = spawnSync(psql, args, {
    input, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', LANG: 'C' }, stdio: ['pipe','pipe','pipe'],
  });
  assertSqlOutcome(result, expected, errorPattern);
  cases += 1;
  return (expected === 0 ? result.stdout : result.stderr).trim();
}
function concurrent(input) { return new Promise((resolve, reject) => {
  const child = spawn(psql, args, { env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', LANG: 'C' }, stdio: ['pipe','pipe','pipe'] });
  let stderr = ''; child.stderr.on('data', value => { stderr += value; }); child.on('error', reject);
  child.on('exit', code => code === 0 ? resolve() : reject(new Error(`concurrent psql ${code}: ${stderr}`)));
  child.stdin.end(input);
}); }

sql(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA midas; CREATE TABLE midas.existing_acl_sentinel(id integer); GRANT USAGE ON SCHEMA midas TO authenticated; GRANT SELECT ON midas.existing_acl_sentinel TO authenticated;
BEGIN; ${migration} ROLLBACK;
SELECT CASE WHEN to_regclass('midas.osiris_history_runs') IS NULL THEN 'rollback-clean' ELSE 'residue' END;`);
assert.equal(sql(`SELECT CASE WHEN to_regclass('midas.osiris_history_runs') IS NULL THEN 'clean' ELSE 'residue' END;`), 'clean');
sql(migration);
assert.equal(sql(`SELECT count(*) FROM information_schema.tables WHERE table_schema='midas' AND table_name IN ('osiris_history_runs','mode_observations');`), '2');
assert.equal(sql(`SELECT string_agg(grantee||':'||privilege_type,',' ORDER BY grantee,privilege_type) FROM information_schema.role_table_grants WHERE table_schema='midas' AND table_name='osiris_history_runs' AND grantee='service_role';`), 'service_role:INSERT,service_role:SELECT');
assert.equal(sql(`SELECT has_schema_privilege('service_role','midas','USAGE');`), 't');
assert.equal(sql(`SELECT has_schema_privilege('authenticated','midas','USAGE') AND has_table_privilege('authenticated','midas.existing_acl_sentinel','SELECT');`), 't');
assert.equal(sql(`SELECT count(*) FROM pg_policies WHERE schemaname='midas' AND tablename IN ('osiris_history_runs','mode_observations');`), '0');
sql(`INSERT INTO auth.users(id) VALUES ('00000000-0000-4000-8000-00000000000a'),('00000000-0000-4000-8000-00000000000b');
INSERT INTO midas.osiris_history_runs(id,owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,error_code,traces,exclusions,deduplication)
VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','BTC/USDT',repeat('a',64),'2026-10-28 09:00Z','2026-10-28 09:00Z','2026-10-28 09:01Z','midas.osiris-history-bridge/1','osiris.world-history/1','connected',null,'[]','[]','{"receivedCount":1,"uniqueCount":1,"duplicateRecordIds":[]}');`);
// Additive migration over an existing row: rollback, conservative default and unchanged privileges.
sql(`BEGIN; ${provenanceMigration} ROLLBACK;`);
assert.equal(sql(`SELECT count(*) FROM information_schema.columns WHERE table_schema='midas' AND table_name='osiris_history_runs' AND column_name='input_kind';`), '0');
sql(provenanceMigration);
assert.equal(sql(`SELECT input_kind FROM midas.osiris_history_runs WHERE id='10000000-0000-4000-8000-000000000001';`), 'unknown');
assert.equal(sql(`SELECT string_agg(grantee||':'||privilege_type,',' ORDER BY grantee,privilege_type) FROM information_schema.role_table_grants WHERE table_schema='midas' AND table_name='osiris_history_runs' AND grantee='service_role';`), 'service_role:INSERT,service_role:SELECT');
assert.equal(sql(`SELECT has_schema_privilege('authenticated','midas','USAGE') AND has_table_privilege('authenticated','midas.existing_acl_sentinel','SELECT');`), 't');
assert.equal(sql(`SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid='midas.osiris_history_runs'::regclass;`), 't');
const provenanceInsert = value => `BEGIN; SET ROLE service_role;
INSERT INTO midas.osiris_history_runs(id,owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,error_code,traces,exclusions,deduplication,input_kind)
SELECT '10000000-0000-4000-8000-000000000099',owner_id,pair,repeat('9',64),market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,error_code,traces,exclusions,deduplication,${value}
FROM midas.osiris_history_runs WHERE id='10000000-0000-4000-8000-000000000001';
SELECT input_kind FROM midas.osiris_history_runs WHERE id='10000000-0000-4000-8000-000000000099'; ROLLBACK;`;
assert.equal(sql(provenanceInsert("'synthetic'")), 'synthetic');
assert.equal(sql(provenanceInsert("'unknown'")), 'unknown');
sql(provenanceInsert("'real'"), 1, /ERROR:\s+23514:/);
sql(provenanceInsert("'unrecognised'"), 1, /ERROR:\s+23514:/);
sql(provenanceInsert('NULL'), 1, /ERROR:\s+23502:/);
sql(`SET ROLE service_role; UPDATE midas.osiris_history_runs SET input_kind='synthetic';`, 1, /ERROR:\s+42501:/);
sql(provenanceMigration, 1, /ERROR:\s+42701:/);
sql(`INSERT INTO midas.osiris_history_runs(owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,traces,exclusions,deduplication)
VALUES ('00000000-0000-4000-8000-00000000000a','',repeat('b',64),now(),now(),now(),'midas.osiris-history-bridge/1','osiris.world-history/1','connected','[]','[]','{"receivedCount":1,"uniqueCount":1,"duplicateRecordIds":[]}');`, 1, /ERROR:\s+23514:/);
sql(`INSERT INTO midas.osiris_history_runs(owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,traces,exclusions,deduplication)
VALUES ('00000000-0000-4000-8000-00000000000a','ETH/USDT',repeat('c',64),now(),now(),now(),'midas.osiris-history-bridge/1','osiris.world-history/1','connected','[]','[]','{}');`, 1, /ERROR:\s+23514:/);
sql(`INSERT INTO midas.osiris_history_runs(owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,traces,exclusions,deduplication)
VALUES ('00000000-0000-4000-8000-00000000000a','ETH/USDT',repeat('d',64),now(),now(),now(),'midas.osiris-history-bridge/1','osiris.world-history/1','connected','[]','[]','{"receivedCount":1}');`, 1, /ERROR:\s+23514:/);
const decision = `{"action":"hold","approved_by_shield":false,"position_size_pct":0}`;
sql(`INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000b','synthetic','foreign','2026-10-28 09:02Z','${decision}');`, 1, /ERROR:\s+23503:/);
sql(`INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','synthetic','buy','2026-10-28 09:02Z','{"action":"buy","approved_by_shield":true,"position_size_pct":1}');`, 1, /ERROR:\s+23514:/);
sql(`INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','synthetic','missing-safety','2026-10-28 09:02Z','{"action":"hold"}');`, 1, /ERROR:\s+23514:/);
sql(`INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','synthetic','empty-decision','2026-10-28 09:02Z','{}');`, 1, /ERROR:\s+23514:/);
const replay = `INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','synthetic','coordinator','2026-10-28 09:02Z','${decision}') ON CONFLICT (run_id,provider,model) DO NOTHING;`;
sql(replay); assert.equal(sql(`${replay} SELECT count(*) FROM midas.mode_observations WHERE run_id='10000000-0000-4000-8000-000000000001' AND model='coordinator';`), '1');
await Promise.all([concurrent(replay), concurrent(replay)]); cases += 1;
assert.equal(sql(`SELECT count(*) FROM midas.mode_observations WHERE run_id='10000000-0000-4000-8000-000000000001' AND model='coordinator';`), '1');
assert.equal(sql(`SET ROLE service_role; SELECT count(*) FROM midas.osiris_history_runs;`), '1');
sql(`SET ROLE service_role;
INSERT INTO midas.osiris_history_runs(id,owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,error_code,traces,exclusions,deduplication)
VALUES ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000a','ETH/USDT',repeat('e',64),'2026-10-28 09:00Z','2026-10-28 09:00Z','2026-10-28 09:01Z','midas.osiris-history-bridge/1','osiris.world-history/1','connected',null,'[]','[]','{"receivedCount":1,"uniqueCount":1,"duplicateRecordIds":[]}');
INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision)
VALUES ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000a','synthetic','service-role','2026-10-28 09:02Z','${decision}');`);
sql(`SET ROLE service_role; UPDATE midas.osiris_history_runs SET pair='ETH/USDT' WHERE id='10000000-0000-4000-8000-000000000001';`, 1, /ERROR:\s+42501:/);
sql(`SET ROLE service_role; DELETE FROM midas.mode_observations WHERE run_id='10000000-0000-4000-8000-000000000002';`, 1, /ERROR:\s+42501:/);
sql(`SET ROLE anon; SELECT count(*) FROM midas.osiris_history_runs;`, 1, /ERROR:\s+42501:/);
sql(`SET ROLE anon; INSERT INTO midas.osiris_history_runs(owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,traces,exclusions,deduplication) VALUES ('00000000-0000-4000-8000-00000000000a','SOL/USDT',repeat('f',64),now(),now(),now(),'midas.osiris-history-bridge/1','osiris.world-history/1','connected','[]','[]','{"receivedCount":1,"uniqueCount":1,"duplicateRecordIds":[]}');`, 1, /ERROR:\s+42501:/);
sql(`SET ROLE authenticated; SELECT count(*) FROM midas.osiris_history_runs;`, 1, /ERROR:\s+42501:/);
sql(`SET ROLE authenticated; INSERT INTO midas.osiris_history_runs(owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,traces,exclusions,deduplication) VALUES ('00000000-0000-4000-8000-00000000000a','SOL/USDT',repeat('f',64),now(),now(),now(),'midas.osiris-history-bridge/1','osiris.world-history/1','connected','[]','[]','{"receivedCount":1,"uniqueCount":1,"duplicateRecordIds":[]}');`, 1, /ERROR:\s+42501:/);
sql(migration, 1, /ERROR:\s+42P07:/);
console.log(`T07_OSIRIS_CASES=${cases}`);
