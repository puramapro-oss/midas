"""Dump and restore fictitious T1 data inside the same isolated tmpfs instance."""
import subprocess, json, datetime, hashlib
NAME='midas-t1-ledger-native-20261021'
IMAGE='sha256:af083ef64d0408c8f098ee6f5c364a59b26f36fbc0f3a334a62c5c1d57362e9b'

def run(args,data=None):
    p=subprocess.run(args,input=data,text=True,capture_output=True,timeout=90)
    if p.returncode: raise RuntimeError(p.stderr[:2000])
    return p.stdout.strip()

def sql(query,db):
    return run(['docker','exec','-i','--user','postgres',NAME,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','/tmp','-U','postgres','-d',db],query)

def snapshot(db):
    queries={
        'ledger':"SELECT coalesce(json_agg(t ORDER BY event_id),'[]'::json) FROM midas.stripe_webhook_events t",
        'transport_effects':"SELECT coalesce(json_agg(t ORDER BY id),'[]'::json) FROM midas.t1_transport_effects t",
        'native_effects':"SELECT coalesce(json_agg(t ORDER BY id),'[]'::json) FROM midas.t1_native_effects t",
        'acl':"SELECT json_build_object('rls',relrowsecurity,'acl',relacl::text) FROM pg_class WHERE oid='midas.stripe_webhook_events'::regclass",
        'functions':"SELECT json_agg(json_build_object('name',proname,'acl',proacl::text,'config',proconfig,'security_definer',prosecdef,'definition',pg_get_functiondef(oid)) ORDER BY proname) FROM pg_proc WHERE pronamespace='midas'::regnamespace AND proname IN ('claim_stripe_webhook_event','complete_stripe_webhook_event','quarantine_stripe_webhook_event')",
    }
    return {k:json.loads(sql(v,db)) for k,v in queries.items()}

state=json.loads(run(['docker','inspect',NAME]))[0]
assert state['Image']==IMAGE and state['Config']['Labels']['midas.t1.qualification']=='rollback-20261021'
assert state['HostConfig']['NetworkMode']=='none' and not state['Mounts']
source=snapshot('qualification')
assert len(source['transport_effects'])==13
assert sql("SELECT count(*) FROM pg_database WHERE datname='restored'",'postgres')=='0'
prefix=['docker','exec','--user','postgres',NAME]
run(prefix+['pg_dump','-h','/tmp','-U','postgres','-d','qualification','-Fc','-f','/tmp/t1-ledger-fixture.dump'])
digest=run(prefix+['sha256sum','/tmp/t1-ledger-fixture.dump']).split()[0]
size=int(run(prefix+['stat','-c','%s','/tmp/t1-ledger-fixture.dump']))
sql('CREATE DATABASE restored','postgres')
run(prefix+['pg_restore','--exit-on-error','-h','/tmp','-U','postgres','-d','restored','/tmp/t1-ledger-fixture.dump'])
restored=snapshot('restored')
assert source==restored,'RESTORE_MISMATCH'
checks=[{'name':'pg_dump_pg_restore_native_'+k,'pass':source[k]==restored[k]} for k in source]
counts=json.loads(sql("SELECT json_object_agg(status,n) FROM (SELECT status,count(*) n FROM midas.stripe_webhook_events GROUP BY status)t",'restored'))
assert set(counts)=={'processing','completed','manual_review'}
checks.append({'name':'all_durable_states_preserved','pass':True,'counts':counts})
print(json.dumps({'status':'PASS','time':datetime.datetime.now(datetime.timezone.utc).isoformat(),'count':len(checks),'tests':checks,'dump_sha256':digest,'dump_bytes':size,'source_snapshot':source,'restored_snapshot_equal':True,'database':'restored','scope':'synthetic data and schema only; same isolated native PostgreSQL major/build; no production backup restored'},indent=2))
