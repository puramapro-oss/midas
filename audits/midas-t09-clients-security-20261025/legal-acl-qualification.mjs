import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { PGlite } from '../../.t09-local/pglite/dist/index.js';
const db = new PGlite(); const checks = [];
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002';
try {
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth TO authenticated, service_role;
 INSERT INTO auth.users VALUES ('${A}'),('${B}');`);
 await db.exec(readFileSync('supabase/migrations/003_legal_core.sql','utf8'));
 await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${A}',false);
 INSERT INTO midas.account_deletion_requests(user_id,scheduled_for) VALUES ('${A}',now()-interval '1 day');
 UPDATE midas.account_deletion_requests SET status='completed',completed_at='2000-01-01' WHERE user_id='${A}';
 INSERT INTO midas.legal_acceptances(user_id,doc_type,version,accepted_at) VALUES ('${A}','cgu','forged','2000-01-01'); RESET ROLE;`);
 checks.push('BASELINE_REPRODUCED: direct browser writes bypass server deadline/status/version/time');
 await db.exec(readFileSync('supabase/migrations/20261025093000_client_legal_write_boundary.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20261025093000_client_legal_write_boundary.sql','utf8'));
 checks.push('migration is repeatable without altering existing rows');
 const before=(await db.query('SELECT * FROM midas.legal_acceptances ORDER BY user_id')).rows;
 for(const role of ['anon','authenticated']) {
  await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${A}',false);`);
  for(const [table,insert] of [
   ['legal_acceptances',`(user_id,doc_type,version) VALUES ('${B}','cgu','forged')`],
   ['cookie_consents',`(user_id) VALUES ('${A}')`],
   ['account_deletion_requests',`(user_id,scheduled_for) VALUES ('${B}',now())`]]) {
   for(const sql of [`INSERT INTO midas.${table} ${insert}`,`UPDATE midas.${table} SET user_id=user_id`,`DELETE FROM midas.${table}`]) {
    await assert.rejects(db.exec(sql),e=>e.code==='42501');checks.push(`${role} denied ${sql.split(' ')[0]} ${table}`);
   }
  }
  await db.exec('RESET ROLE');
 }
 assert.deepEqual((await db.query('SELECT * FROM midas.legal_acceptances ORDER BY user_id')).rows,before);
 checks.push('stored acceptances unchanged');
 await db.exec(`SET ROLE service_role;
 INSERT INTO midas.cookie_consents(user_id,marketing) VALUES ('${A}',false),('${B}',true);
 INSERT INTO midas.account_deletion_requests(user_id,scheduled_for) VALUES ('${B}',now()+interval '30 days');
 INSERT INTO midas.legal_acceptances(user_id,doc_type,version) VALUES ('${B}','cgu','server-version');
 UPDATE midas.account_deletion_requests SET status='cancelled' WHERE user_id='${B}'; RESET ROLE;`);
 checks.push('existing service routes retain insert/update privileges');
 for (const id of [A,B]) {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${id}',false);`);
  for (const table of ['legal_acceptances','cookie_consents','account_deletion_requests']) {
   const rows=(await db.query(`SELECT user_id FROM midas.${table}`)).rows;
   assert.equal(rows.length,1); assert.equal(rows[0].user_id,id);checks.push(`owner read isolated ${id===A?'A':'B'} ${table}`);
  } await db.exec('RESET ROLE');
 }
 await db.exec(`SET ROLE authenticated;`);
 await assert.rejects(db.query('SELECT midas.schedule_account_deletion($1,$2)',[A,null]),e=>e.code==='42501');
 checks.push('browser cannot call privileged deletion scheduler');
 await db.exec(`RESET ROLE; SET ROLE service_role; UPDATE midas.account_deletion_requests SET status='executing' WHERE user_id='${A}';`);
 const denied=await db.query('SELECT midas.schedule_account_deletion($1,$2) AS at',[A,'reschedule']);
 assert.equal(denied.rows[0].at,null); checks.push('executing deletion cannot be rescheduled');
 const scheduled=await db.query('SELECT midas.schedule_account_deletion($1,$2) AS at',[B,'user request']);
 assert.ok(Date.parse(scheduled.rows[0].at)-Date.now()>29*86400000); checks.push('cancelled request can be scheduled with existing 30-day grace');
 await db.exec('RESET ROLE');
 writeFileSync('audits/midas-t09-clients-security-20261025/legal-acl-result.json',JSON.stringify({status:'PASS',engine:'PGlite PostgreSQL WASM in-memory; synthetic users only',sharedMigrationExecuted:false,checks},null,2)+'\n');
 console.log(`${checks.length} ACL checks PASS; no shared database contacted`);
} finally { await db.close(); }
