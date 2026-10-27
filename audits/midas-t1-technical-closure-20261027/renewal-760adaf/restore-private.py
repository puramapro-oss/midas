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
OUT=ROOT/'renewal-760adaf'
NAME = 'midas-t01-closure-pg'
RUNC = ['runc','--root',str(ROOT/'runc-state')]
EXEC = RUNC+['exec','--user','105:106',NAME]
stage = 'preflight'
log = (OUT/'restore-private.log').open('xb')
def run(args, data=None):
    result = subprocess.run(args,input=data,capture_output=True,timeout=180)
    log.write(result.stderr);log.flush()
    assert result.returncode==0, 'PRIVATE_COMMAND_FAILED'
    return result.stdout
def sql(query, database='postgres', user='restore_admin'):
    return run(EXEC+['psql','-X','-h','/qualification/socket','-U',user,'-d',database,'-At','-v','ON_ERROR_STOP=1'],query.encode()).decode().strip()
try:
    state=json.loads(run(RUNC+['state',NAME]));assert state['status']=='running'
    assert os.readlink('/proc/1/ns/net')!=os.readlink('/proc/'+str(state['pid'])+'/ns/net')
    backup=json.loads((OUT/'backup.json').read_text())
    prior=json.loads((ROOT/'backup.json').read_text())
    def item(receipt,name):return next(x for x in receipt['items'] if x['file']==name+'.cms')['plain']
    assert item(backup,'roles.sql')==item(prior,'roles.sql'), 'ROLE_DEFINITION_DRIFT'
    assert sql('SHOW shared_preload_libraries;')=='pg_net,pg_stat_statements'
    stage='restore_database'
    sql('CREATE DATABASE midas_restored_760adaf OWNER postgres TEMPLATE template0;')
    toc=run(EXEC+['pg_restore','--list','/qualification/recovery-760adaf/postgres.dump']).decode()
    lines=toc.splitlines(keepends=True)
    special=[line for line in lines if ' ACL graphql_public FUNCTION graphql(' in line]
    assert len(special)==1, 'GRAPHQL_ACL_CARDINALITY'
    for name,content in [('pre.list',''.join(line for line in lines if line not in special)),('graphql-acl.list',''.join(special))]:
        p=ROOT/'postgres-data/recovery-760adaf'/name;p.write_text(content);os.chown(p,105,106)
    restore=EXEC+['pg_restore','--exit-on-error','--single-transaction','-h','/qualification/socket','-U','restore_admin','-d','midas_restored_760adaf']
    run(restore+['--section=pre-data','--use-list=/qualification/recovery-760adaf/pre.list','/qualification/recovery-760adaf/postgres.dump'])
    sql((ROOT/'postgres-data/recovery-760adaf/graphql-bootstrap.sql').read_text(),'midas_restored_760adaf')
    run(restore+['--use-list=/qualification/recovery-760adaf/graphql-acl.list','/qualification/recovery-760adaf/postgres.dump'])
    for section in ['data','post-data']:
        stage='restore_'+section
        run(restore+['--section='+section,'/qualification/recovery-760adaf/postgres.dump'])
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
    );""",'midas_restored_760adaf'))
    assert checks['halt'] is True and checks['tables']>=28 and checks['risk_rows']>0
    assert all(checks[k] for k in ['graphql_wrapper','authorizations','intents','events','stripe_ledger'])
    assert checks['extensions']['pg_net']=='0.14.0' and checks['extensions']['pg_graphql']=='1.5.11'
    stage='compare_production_static_guards'
    prod=json.loads(run(['docker','exec','-i','purama-midas-supabase-db-production','psql','-X','-U','supabase_admin','-d','postgres','-At','-v','ON_ERROR_STOP=1'],b"SELECT json_build_object('halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),'risk_hash',(SELECT md5(string_agg(row_to_json(t)::text,E'\\n' ORDER BY user_id,provider)) FROM midas.user_risk_settings t));"))
    assert prod['halt']==checks['halt'] and prod['risk_hash']==checks['risk_hash']
    # Exercise a restored Supabase extension function without changing data.
    assert sql("SELECT graphql_public.graphql(NULL,'{ __typename }',NULL,NULL) IS NOT NULL;",'midas_restored_760adaf')=='t'
    receipt={'status':'PASS','backup':backup['created_at'],'candidate':'760adaf0c8192256fbff002344f119253efcc7ef','source':'offsite ciphertext decrypted on Mac and streamed over SSH','private_key_transferred':False,'configuration_restored_to_test':False,'roles_reused_by_exact_hash':True,'redis_restore_reused_if_same_plain_hash':item(backup,'valkey.rdb')==item(prior,'valkey.rdb'),'checks':checks,'production_static_guards_match':True,'database':'midas_restored_760adaf','namespace_network':'private with no host interface','sql_errors_fatal':True,'production_writes':0}
except Exception as error:
    receipt={'status':'BLOCKED','stage':stage,'error_class':type(error).__name__,'reason':str(error) if isinstance(error,AssertionError) else 'PRIVATE_LOG_PRESERVED'}
receipt['checked_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
(OUT/'restore.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt,indent=2))
raise SystemExit(0 if receipt['status']=='PASS' else 1)
