#!/usr/bin/env python3
"""One-use restore, with preserved logs and no production mutation."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

ROOT = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
NAME = 'midas-t01-closure-pg'
RUNC = ['runc','--root',str(ROOT/'runc-state')]
EXEC = RUNC+['exec','--user','105:106',NAME]
stage = 'preflight'
log = (ROOT/'restore-private.log').open('xb')
def run(args, data=None):
    result = subprocess.run(args,input=data,capture_output=True,timeout=180)
    log.write(result.stderr);log.flush()
    assert result.returncode==0, 'PRIVATE_COMMAND_FAILED'
    return result.stdout
def sql(query, database='postgres', user='restore_admin'):
    return run(EXEC+['psql','-X','-h','/tmp','-U',user,'-d',database,'-At','-v','ON_ERROR_STOP=1'],query.encode()).decode().strip()
try:
    state=json.loads(run(RUNC+['state',NAME]));assert state['status']=='running'
    assert os.readlink('/proc/1/ns/net')!=os.readlink('/proc/'+str(state['pid'])+'/ns/net')
    stage='enable_private_extension_preloads'
    run(RUNC+['kill',NAME,'SIGINT'])
    for _ in range(30):
        if json.loads(run(RUNC+['state',NAME]))['status']=='stopped':break
        time.sleep(1)
    assert json.loads(run(RUNC+['state',NAME]))['status']=='stopped'
    run(RUNC+['delete',NAME]) # Only the stopped, exclusive runc state; data retained.
    bundle=ROOT/'postgres-bundle-v2'
    config=json.loads((bundle/'config.json').read_text())
    config['process']['args']=['postgres','-D','/qualification/data','-c','listen_addresses=','-c','unix_socket_directories=/tmp','-c','max_connections=50','-c','shared_buffers=64MB','-c','shared_preload_libraries=pg_net,pg_stat_statements','-c','fsync=on','-c','full_page_writes=on','-c','synchronous_commit=on','-c','wal_level=logical']
    (bundle/'config.json').write_text(json.dumps(config,indent=2)+'\n')
    with (ROOT/'postgres-restarted.log').open('xb') as output:
        subprocess.run(RUNC+['run','--detach','--bundle',str(bundle),NAME],stdout=output,stderr=output,check=True)
    for _ in range(30):
        probe=subprocess.run(EXEC+['pg_isready','-h','/tmp','-U','postgres'],capture_output=True)
        if probe.returncode==0:break
        time.sleep(1)
    assert probe.returncode==0
    assert sql('SHOW shared_preload_libraries;',user='postgres')=='pg_net,pg_stat_statements'
    sql('CREATE ROLE restore_admin SUPERUSER LOGIN;',user='postgres')
    stage='restore_roles'
    roles=(ROOT/'postgres-data/recovery/roles.sql').read_text()
    assert roles.count('CREATE ROLE postgres;')==1
    sql(roles.replace('CREATE ROLE postgres;','-- Initial private role already exists.'))
    stage='restore_database'
    sql('CREATE DATABASE midas_restored OWNER postgres TEMPLATE template0;')
    toc=run(EXEC+['pg_restore','--list','/qualification/recovery/postgres.dump']).decode()
    lines=toc.splitlines(keepends=True)
    special=[line for line in lines if ' ACL graphql_public FUNCTION graphql(' in line]
    assert len(special)==1, 'GRAPHQL_ACL_CARDINALITY'
    for name,content in [('pre.list',''.join(line for line in lines if line not in special)),('graphql-acl.list',''.join(special))]:
        p=ROOT/'postgres-data/recovery'/name;p.write_text(content);os.chown(p,105,106)
    restore=EXEC+['pg_restore','--exit-on-error','--single-transaction','-h','/tmp','-U','restore_admin','-d','midas_restored']
    run(restore+['--section=pre-data','--use-list=/qualification/recovery/pre.list','/qualification/recovery/postgres.dump'])
    sql((ROOT/'postgres-data/recovery/graphql-bootstrap.sql').read_text(),'midas_restored')
    run(restore+['--use-list=/qualification/recovery/graphql-acl.list','/qualification/recovery/postgres.dump'])
    for section in ['data','post-data']:
        stage='restore_'+section
        run(restore+['--section='+section,'/qualification/recovery/postgres.dump'])
    stage='validate_restored_database'
    checks=json.loads(sql("""SELECT json_build_object(
      'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
      'tables',(SELECT count(*) FROM information_schema.tables WHERE table_schema='midas' AND table_type='BASE TABLE'),
      'graphql_wrapper',to_regprocedure('graphql_public.graphql(text,text,jsonb,jsonb)') IS NOT NULL,
      'extensions',(SELECT json_object_agg(extname,extversion) FROM pg_extension),
      'authorizations',to_regclass('midas.live_trading_authorizations') IS NOT NULL,
      'intents',to_regclass('midas.live_execution_intents') IS NOT NULL,
      'events',to_regclass('midas.live_execution_events') IS NOT NULL,
      'stripe_ledger',to_regclass('midas.stripe_webhook_events') IS NOT NULL,
      'risk_rows',(SELECT count(*) FROM midas.user_risk_settings),
      'risk_hash',(SELECT md5(string_agg(row_to_json(t)::text,E'\\n' ORDER BY user_id,provider)) FROM midas.user_risk_settings t)
    );""",'midas_restored'))
    assert checks['halt'] is True and checks['tables']>=28 and checks['risk_rows']>0
    assert all(checks[k] for k in ['graphql_wrapper','authorizations','intents','events','stripe_ledger'])
    assert checks['extensions']['pg_net']=='0.14.0' and checks['extensions']['pg_graphql']=='1.5.11'
    stage='compare_production_static_guards'
    prod=json.loads(run(['docker','exec','-i','purama-midas-supabase-db-production','psql','-X','-U','supabase_admin','-d','postgres','-At','-v','ON_ERROR_STOP=1'],b"SELECT json_build_object('halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),'risk_hash',(SELECT md5(string_agg(row_to_json(t)::text,E'\\n' ORDER BY user_id,provider)) FROM midas.user_risk_settings t));"))
    assert prod['halt']==checks['halt'] and prod['risk_hash']==checks['risk_hash']
    # Exercise a restored Supabase extension function without changing data.
    assert sql("SELECT graphql_public.graphql(NULL,'{ __typename }',NULL,NULL) IS NOT NULL;",'midas_restored')=='t'
    receipt={'status':'PASS','backup':'20261027T185607Z','candidate':'f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5','source':'offsite ciphertext decrypted on Mac and streamed over SSH','private_key_transferred':False,'configuration_restored_to_test':False,'checks':checks,'production_static_guards_match':True,'database':'midas_restored','namespace_network':'private with no host interface','sql_errors_fatal':True,'production_writes':0}
except Exception as error:
    receipt={'status':'BLOCKED','stage':stage,'error_class':type(error).__name__,'reason':str(error) if isinstance(error,AssertionError) else 'PRIVATE_LOG_PRESERVED'}
receipt['checked_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
(ROOT/'restore.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt,indent=2))
raise SystemExit(0 if receipt['status']=='PASS' else 1)
