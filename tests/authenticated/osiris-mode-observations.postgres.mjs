import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const psql = process.env.MIDAS_OSIRIS_PSQL;
const port = process.env.MIDAS_OSIRIS_TEST_PG_PORT;
const database = process.env.MIDAS_OSIRIS_TEST_DATABASE;
const user = process.env.MIDAS_OSIRIS_TEST_PG_USER;
assert.ok(psql?.startsWith('/')); assert.match(port ?? '', /^\d+$/); assert.equal(database, 'midas_osiris_t07'); assert.equal(user, 'midas_t07');
const migration = await readFile(path.join(root, 'supabase/migrations/20261028120000_osiris_mode_observations.sql'), 'utf8');
const args = ['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,'-U',user,'-d',database,'-At'];
let cases = 0;
function sql(input, expected = 0) {
  try { const output = execFileSync(psql, args, { input, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', LANG: 'C' }, stdio: ['pipe','pipe','pipe'] });
    assert.equal(expected, 0); cases += 1; return output.trim();
  } catch (error) { if (expected === 0) throw error; assert.notEqual(error.status, 0); cases += 1; return String(error.stderr); }
}
function concurrent(input) { return new Promise((resolve, reject) => {
  const child = spawn(psql, args, { env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', LANG: 'C' }, stdio: ['pipe','pipe','pipe'] });
  let stderr = ''; child.stderr.on('data', value => { stderr += value; }); child.on('error', reject);
  child.on('exit', code => code === 0 ? resolve() : reject(new Error(`concurrent psql ${code}: ${stderr}`)));
  child.stdin.end(input);
}); }

sql(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
BEGIN; ${migration} ROLLBACK;
SELECT CASE WHEN to_regclass('midas.osiris_history_runs') IS NULL THEN 'rollback-clean' ELSE 'residue' END;`);
assert.equal(sql(`SELECT CASE WHEN to_regclass('midas.osiris_history_runs') IS NULL THEN 'clean' ELSE 'residue' END;`), 'clean');
sql(migration);
assert.equal(sql(`SELECT count(*) FROM information_schema.tables WHERE table_schema='midas' AND table_name IN ('osiris_history_runs','mode_observations');`), '2');
assert.equal(sql(`SELECT string_agg(grantee||':'||privilege_type,',' ORDER BY grantee,privilege_type) FROM information_schema.role_table_grants WHERE table_schema='midas' AND table_name='osiris_history_runs' AND grantee='service_role';`), 'service_role:INSERT,service_role:SELECT');
assert.equal(sql(`SELECT count(*) FROM pg_policies WHERE schemaname='midas' AND tablename IN ('osiris_history_runs','mode_observations');`), '0');
sql(`INSERT INTO auth.users(id) VALUES ('00000000-0000-4000-8000-00000000000a'),('00000000-0000-4000-8000-00000000000b');
INSERT INTO midas.osiris_history_runs(id,owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,error_code,traces,exclusions,deduplication)
VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','BTC/USDT',repeat('a',64),'2026-10-28 09:00Z','2026-10-28 09:00Z','2026-10-28 09:01Z','midas.osiris-history-bridge/1','osiris.world-history/1','connected',null,'[]','[]','{"receivedCount":1,"uniqueCount":1,"duplicateRecordIds":[]}');`);
sql(`INSERT INTO midas.osiris_history_runs(owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,bridge_contract,upstream_contract,connection_state,traces,exclusions,deduplication)
VALUES ('00000000-0000-4000-8000-00000000000a','',repeat('b',64),now(),now(),now(),'midas.osiris-history-bridge/1','osiris.world-history/1','connected','[]','[]','{"receivedCount":1,"uniqueCount":1,"duplicateRecordIds":[]}');`, 1);
const decision = `{"action":"hold","approved_by_shield":false,"position_size_pct":0}`;
sql(`INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000b','synthetic','foreign','2026-10-28 09:02Z','${decision}');`, 1);
sql(`INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','synthetic','buy','2026-10-28 09:02Z','{"action":"buy","approved_by_shield":true,"position_size_pct":1}');`, 1);
sql(`INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','synthetic','missing-safety','2026-10-28 09:02Z','{"action":"hold"}');`, 1);
const replay = `INSERT INTO midas.mode_observations(run_id,owner_id,provider,model,observed_at,decision) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000a','synthetic','coordinator','2026-10-28 09:02Z','${decision}') ON CONFLICT (run_id,provider,model) DO NOTHING;`;
sql(replay); assert.equal(sql(`${replay} SELECT count(*) FROM midas.mode_observations WHERE run_id='10000000-0000-4000-8000-000000000001' AND model='coordinator';`), '1');
await Promise.all([concurrent(replay), concurrent(replay)]); cases += 1;
assert.equal(sql(`SELECT count(*) FROM midas.mode_observations WHERE run_id='10000000-0000-4000-8000-000000000001' AND model='coordinator';`), '1');
sql(`SET ROLE service_role; UPDATE midas.osiris_history_runs SET pair='ETH/USDT' WHERE id='10000000-0000-4000-8000-000000000001';`, 1);
sql(migration, 1);
console.log(`T07_OSIRIS_CASES=${cases}`);
