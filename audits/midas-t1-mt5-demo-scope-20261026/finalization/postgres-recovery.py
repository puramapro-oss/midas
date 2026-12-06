#!/usr/bin/env python3
"""New-schema crash/WAL/logical-restore qualification, isolated fixture only.
Not a production backup restoration or disk/power-loss certification.
"""
import hashlib
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
migration = base.parents[2] / "supabase/migrations/20261026210000_demo_account_isolation.sql"
image = "sha256:af083ef64d0408c8f098ee6f5c364a59b26f36fbc0f3a334a62c5c1d57362e9b"
remote = r'''import datetime,hashlib,json,subprocess,uuid
migration=__MIGRATION__
image=__IMAGE__
name='midas-t01-recovery-'+uuid.uuid4().hex[:16]
checks=[]
def execute(args, data=None, ok=True):
 p=subprocess.run(args,input=data,text=True,capture_output=True,timeout=45)
 if ok and p.returncode: raise RuntimeError('FIXTURE_COMMAND_FAILED:'+args[0]+':'+p.stderr[:1500])
 return p
reserve=8*1024**3
before=int(execute(['df','-B1','--output=avail','/']).stdout.splitlines()[-1])
assert before>=reserve+32*1024**2,'DISK_RESERVE_REQUIRED'
def sql(query, db='postgres', ok=True):
 return execute(['docker','exec','-i','--user','postgres',name,'psql','-X','-U','postgres','-d',db,'-At','-v','ON_ERROR_STOP=1'],query,ok)
def cmd(*args):
 return execute(['docker','exec','--user','postgres',name,*args]).stdout
created=False
try:
 execute(['docker','run','-d','--name',name,'--network','none','--ipc','private','--read-only','--memory','512m','--cpus','1','--log-driver','none','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,nosuid,nodev,size=256m,mode=1777','--entrypoint','/bin/sh',image,'-c','exec sleep infinity'])
 created=True
 cmd('initdb','-D','/tmp/pg','-A','trust','-U','postgres','--no-locale')
 options='-c listen_addresses= -c unix_socket_directories=/tmp -c shared_buffers=16MB -c max_connections=10'
 cmd('pg_ctl','-D','/tmp/pg','-l','/tmp/pg.log','-w','-t','15','-o',options,'start')
 # Explicit private socket; never TCP, production db or credentials.
 def socket_sql(query,db='postgres',ok=True):
  return execute(['docker','exec','-i','--user','postgres',name,'psql','-h','/tmp','-X','-U','postgres','-d',db,'-At','-v','ON_ERROR_STOP=1'],query,ok)
 sql=socket_sql
 sql("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth; CREATE SCHEMA midas; CREATE TABLE auth.users(id uuid PRIMARY KEY); INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000001'); CREATE TABLE public.system_settings(id int PRIMARY KEY,trading_halted boolean); INSERT INTO public.system_settings VALUES(1,true); CREATE TABLE midas.user_risk_settings(user_id uuid,emergency_stop boolean); INSERT INTO midas.user_risk_settings VALUES('00000000-0000-4000-8000-000000000001',true); GRANT USAGE ON SCHEMA midas TO service_role; ALTER DEFAULT PRIVILEGES IN SCHEMA midas GRANT ALL ON TABLES TO anon,authenticated,service_role;")
 sql(migration)
 assert sql("SELECT count(*) FROM pg_tables WHERE schemaname='midas' AND tablename LIKE 'demo_execution_%'").stdout.strip()=='6'
 checks.append('exact additive schema applies on native PostgreSQL, six tables')
 owner="'00000000-0000-4000-8000-000000000001'"
 sql("INSERT INTO midas.demo_execution_accounts(owner_id,provider,account_id,limits,ceilings) VALUES ("+owner+",'metaapi','fixture-demo','{}','{}');")
 assert sql("SELECT emergency_stop FROM midas.demo_execution_accounts").stdout.strip()=='t'
 checks.append('new demo stop armed by default; no automatic authorization')
 sql("INSERT INTO midas.demo_execution_intents(owner_id,provider,account_id,durable_key,idempotency_key,intent,multiplier,state) VALUES ("+owner+",'metaapi','fixture-demo','unknown-key','unknown-key','{}',1,'unknown'); INSERT INTO midas.demo_execution_events(owner_id,provider,account_id,durable_key,event) VALUES ("+owner+",'metaapi','fixture-demo','unknown-key','{\"state\":\"unknown\"}'); INSERT INTO midas.demo_execution_commands(owner_id,provider,account_id,durable_key,intent,state) VALUES ("+owner+",'metaapi','fixture-demo','modify-key','{}','unknown'); CHECKPOINT;")
 # Committed WAL after checkpoint must be replayed after immediate shutdown.
 sql("INSERT INTO midas.demo_execution_losses VALUES ("+owner+",'metaapi','fixture-demo',CURRENT_DATE,0.07);")
 def snapshot(db='postgres'):
  tables=['demo_execution_accounts','demo_execution_intents','demo_execution_positions','demo_execution_losses','demo_execution_events','demo_execution_commands','user_risk_settings']
  rows={t:sql('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),\'[]\'::jsonb) FROM midas.'+t+' t',db).stdout.strip() for t in tables}
  rows['global']=sql('SELECT trading_halted FROM public.system_settings',db).stdout.strip()
  rows['rls']=sql("SELECT bool_and(relrowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='midas' AND c.relname LIKE 'demo_execution_%' AND c.relkind='r'",db).stdout.strip()
  rows['audit_acl']=sql("SELECT has_table_privilege('service_role','midas.demo_execution_events','INSERT') AND NOT has_table_privilege('service_role','midas.demo_execution_events','UPDATE') AND NOT has_table_privilege('service_role','midas.demo_execution_events','DELETE')",db).stdout.strip()
  return rows
 original=snapshot()
 cmd('pg_ctl','-D','/tmp/pg','-m','immediate','-w','-t','15','stop')
 cmd('pg_ctl','-D','/tmp/pg','-l','/tmp/pg.log','-w','-t','15','-o',options,'start')
 assert snapshot()==original,'CRASH_RECOVERY_DRIFT'
 log=cmd('cat','/tmp/pg.log')
 assert 'redo starts at' in log and 'redo done at' in log,'WAL_REPLAY_NOT_OBSERVED'
 checks.append('immediate server crash: committed post-checkpoint WAL replay observed, exact journal retained')
 assert sql("SELECT state FROM midas.demo_execution_intents").stdout.strip()=='unknown'
 assert sql("INSERT INTO midas.demo_execution_intents SELECT * FROM midas.demo_execution_intents",ok=False).returncode!=0
 checks.append('unknown intent and protection command retained, duplicate durable key rejected after recovery')
 cmd('pg_dump','-h','/tmp','-U','postgres','-Fc','-f','/tmp/demo.dump','postgres')
 cmd('createdb','-h','/tmp','-U','postgres','restored')
 cmd('pg_restore','-h','/tmp','-U','postgres','--exit-on-error','--single-transaction','-d','restored','/tmp/demo.dump')
 assert snapshot('restored')==original,'RESTORE_DATA_OR_ACL_DRIFT'
 checks.append('logical restore into a separate database preserves six tables, data, unknown states, RLS and audit ACL')
 assert original['global']=='t' and original['rls']=='t' and original['audit_acl']=='t'
 checks.append('global halt, real personal stop and append-only service audit survive crash and restore')
 replay=sql(migration,'restored',ok=False)
 assert replay.returncode!=0 and snapshot('restored')==original,'MIGRATION_REPLAY_NOT_FAIL_CLOSED'
 checks.append('migration replay fails nonzero and leaves existing data unchanged')
 failure=sql('BEGIN; CREATE TABLE must_rollback(id int); SELECT 1/0; COMMIT;','restored',ok=False)
 assert failure.returncode!=0 and sql("SELECT to_regclass('must_rollback') IS NULL",'restored').stdout.strip()=='t'
 checks.append('SQL error is nonzero with transactional rollback, no printed PASS can substitute')
 after=int(execute(['df','-B1','--output=avail','/']).stdout.splitlines()[-1]);assert after>=reserve
 print(json.dumps({'status':'PASS','checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'checks':checks,'count':len(checks),'migrationSha256':hashlib.sha256(migration.encode()).hexdigest(),'postgresVersion':cmd('postgres','--version').strip(),'image':image,'rootAvailableBefore':before,'rootAvailableAfter':after,'network':'none','ipc':'private','volumes':[],'storage':'private tmpfs; server-crash only, not host/power-loss qualification','brokerRequests':0,'productionWrites':0,'productionBackupRestored':False}))
finally:
 if created:execute(['docker','rm','-f',name])
'''
remote = remote.replace("__MIGRATION__", repr(migration.read_text())).replace("__IMAGE__", repr(image))
result = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "purama-ovh", "python3 -B -"], input=remote, text=True, capture_output=True, timeout=240)
if result.returncode:
    # Only synthetic fixture SQL appears in remote diagnostics.
    with (base / "postgres-recovery-error.log").open("x") as f: f.write(result.stderr)
    raise SystemExit("ISOLATED_RECOVERY_FAILED; inspect fixture error receipt")
receipt = json.loads(result.stdout)
with (base / "postgres-recovery.json").open("x") as f: json.dump(receipt, f, indent=2); f.write("\n")
print(json.dumps(receipt))
