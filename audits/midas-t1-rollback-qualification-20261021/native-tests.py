"""Run only against the named T1 synthetic PostgreSQL instance over stdin."""
import subprocess, json, uuid, concurrent.futures, hashlib, time, datetime, base64

NAME='midas-t1-ledger-native-20261021'
DB='qualification'
IMAGE='sha256:af083ef64d0408c8f098ee6f5c364a59b26f36fbc0f3a334a62c5c1d57362e9b'
results=[]

def command(args, data=None, check=True):
    p=subprocess.run(args,input=data,text=True,capture_output=True,timeout=90)
    if check and p.returncode: raise RuntimeError(p.stderr[:2000])
    return p

def sql(query, check=True, database=DB):
    return command(['docker','exec','-i','--user','postgres',NAME,'psql','-X','-qAt',
        '-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-h','/tmp','-U','postgres','-d',database],query,check)

def out(query): return sql(query).stdout.strip()

def expect(name,condition,details=None):
    results.append({'name':name,'pass':bool(condition),'details':details})
    if not condition: raise AssertionError(name)

def claim(event,token=None,payload='a'*64):
    token=token or str(uuid.uuid4())
    return out("SET ROLE service_role; SELECT midas.claim_stripe_webhook_event('%s','fixture.test','object_fixture','%s','%s');"%(event,payload,token))

def crash(label):
    prefix=['docker','exec','--user','postgres',NAME]
    command(prefix+['pg_ctl','-D','/tmp/t1-pg','-m','immediate','-w','stop'])
    options="-c listen_addresses='' -c unix_socket_directories=/tmp -c max_connections=40 -c shared_buffers=32MB -c fsync=on -c full_page_writes=on -c synchronous_commit=on"
    command(prefix+['pg_ctl','-D','/tmp/t1-pg','-l','/tmp/postgres.log','-o',options,'-w','start'])
    settings=json.loads(out("SELECT json_build_object('fsync',current_setting('fsync'),'full_page_writes',current_setting('full_page_writes'),'synchronous_commit',current_setting('synchronous_commit'))"))
    expect('crash-restart-'+label,all(x=='on' for x in settings.values()),settings)

state=json.loads(command(['docker','inspect',NAME]).stdout)[0]
assert state['Image']==IMAGE and state['Config']['Labels']['midas.t1.qualification']=='rollback-20261021'
assert state['HostConfig']['NetworkMode']=='none' and state['HostConfig']['ReadonlyRootfs']
assert state['HostConfig']['Tmpfs']['/tmp'].find('size=512m')>=0
assert not state['Mounts']
mount=command(['docker','exec',NAME,'df','-PT','/tmp']).stdout
expect('fixture-tmpfs-isolation','tmpfs' in mount,{'network':'none','no_volumes':True,'tmpfs_df':mount.strip()})
version=out('SELECT version()')
sql('CREATE SCHEMA midas; GRANT USAGE ON SCHEMA midas TO anon,authenticated,service_role;')
migration=base64.b64decode(MIGRATION_BASE64).decode()
expect('exact-migration',hashlib.sha256(migration.encode()).hexdigest()=='a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f')
sql(migration)
sql('CREATE TABLE midas.t1_native_effects(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, event_id text NOT NULL);')
expect('rls-enabled',out("SELECT relrowsecurity FROM pg_class WHERE oid='midas.stripe_webhook_events'::regclass")=='t')
for role in ['anon','authenticated']:
    for label,query in [('table','SELECT * FROM midas.stripe_webhook_events'),('claim',"SELECT midas.claim_stripe_webhook_event('evt_acl','fixture.test','obj','%s','%s')"%('a'*64,uuid.uuid4()))]:
        r=sql('SET ROLE '+role+'; '+query,False)
        expect(role+'-'+label+'-denied',r.returncode!=0 and '42501' in r.stderr,{'sqlstate':'42501','returncode':r.returncode})
tokens=[str(uuid.uuid4()) for _ in range(16)]
with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
    claims=list(pool.map(lambda token:claim('evt_native_concurrent',token),tokens))
expect('16-concurrent-native-sessions-one-owner',claims.count('claimed')==1 and claims.count('processing')==15,claims)
winner=tokens[claims.index('claimed')]
wrong=str(uuid.uuid4())
expect('wrong-token-cannot-complete',out("SET ROLE service_role; SELECT midas.complete_stripe_webhook_event('evt_native_concurrent','%s')"%wrong)=='f')
out("INSERT INTO midas.t1_native_effects(event_id) VALUES('evt_native_concurrent')")
expect('owner-completes',out("SET ROLE service_role; SELECT midas.complete_stripe_webhook_event('evt_native_concurrent','%s')"%winner)=='t')
with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
    replay=list(pool.map(lambda _:claim('evt_native_concurrent'),range(16)))
expect('16-completed-replays-no-dispatch',all(x=='completed' for x in replay) and out("SELECT count(*) FROM midas.t1_native_effects WHERE event_id='evt_native_concurrent'")=='1')
expect('payload-conflict-no-dispatch',claim('evt_native_concurrent',payload='b'*64)=='conflict')
expect('bad-payload-rejected',claim('evt_native_invalid',payload='bad')=='conflict')
null=sql("SELECT midas.claim_stripe_webhook_event('evt_native_null','fixture.test','obj',NULL,'%s')"%uuid.uuid4(),False)
expect('null-payload-fails-closed',null.returncode!=0 and '23502' in null.stderr,{'sqlstate':'23502'})

expect('claim-before-crash',claim('evt_native_crash_before')=='claimed')
crash('claim-before-effect')
expect('claim-survives-crash-no-automatic-reexecution',claim('evt_native_crash_before')=='processing' and out("SELECT count(*) FROM midas.t1_native_effects WHERE event_id='evt_native_crash_before'")=='0')
out("UPDATE midas.stripe_webhook_events SET claimed_at=now()-interval '16 minutes' WHERE event_id='evt_native_crash_before'")
expect('stale-after-crash-quarantined',claim('evt_native_crash_before')=='manual_review')
expect('effect-before-crash-claim',claim('evt_native_crash_after')=='claimed')
out("INSERT INTO midas.t1_native_effects(event_id) VALUES('evt_native_crash_after')")
crash('effect-before-completion')
expect('effect-survives-crash-one-row',claim('evt_native_crash_after')=='processing' and out("SELECT count(*) FROM midas.t1_native_effects WHERE event_id='evt_native_crash_after'")=='1')
out("UPDATE midas.stripe_webhook_events SET claimed_at=now()-interval '16 minutes' WHERE event_id='evt_native_crash_after'")
expect('ambiguous-effect-quarantined-never-replayed',claim('evt_native_crash_after')=='manual_review' and out("SELECT count(*) FROM midas.t1_native_effects WHERE event_id='evt_native_crash_after'")=='1')
expect('completed-survives-two-crashes',claim('evt_native_concurrent')=='completed')

# A client connection lost within an uncommitted transaction must leave no claim.
psql=['docker','exec','-i','--user','postgres',NAME,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','/tmp','-U','postgres','-d',DB]
pending=subprocess.Popen(psql,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
pending.stdin.write("SET application_name='t1_rollback_uncommitted'; BEGIN; SELECT midas.claim_stripe_webhook_event('evt_native_uncommitted','fixture.test','object_fixture','%s','%s'); SELECT pg_sleep(60); COMMIT;\n"%('a'*64,uuid.uuid4()));pending.stdin.flush()
backend=''
for _ in range(50):
    backend=out("SELECT pid FROM pg_stat_activity WHERE application_name='t1_rollback_uncommitted' AND wait_event='PgSleep'")
    if backend: break
    time.sleep(.1)
assert backend.isdigit(), 'fixture backend did not reach pending transaction'
out('SELECT pg_terminate_backend('+backend+')')
pending.stdin.close();pending.wait(timeout=20)
expect('uncommitted-connection-loss-rolls-back',pending.returncode!=0 and out("SELECT count(*) FROM midas.stripe_webhook_events WHERE event_id='evt_native_uncommitted'")=='0')
expect('retry-after-proven-rollback-can-claim',claim('evt_native_uncommitted')=='claimed')

logs=command(['docker','exec',NAME,'cat','/tmp/postgres.log']).stdout
recovery=[x for x in logs.splitlines() if any(s in x for s in ['was interrupted','redo starts','redo done','recovery','ready to accept'])]
expect('native-wal-recovery-observed',sum('was interrupted' in x for x in recovery)>=2 and sum('redo done' in x for x in recovery)>=2,recovery)
print(json.dumps({'status':'PASS','time':datetime.datetime.now(datetime.timezone.utc).isoformat(),'postgres':version,'tests':results,'count':len(results),'limits':['native PostgreSQL process crash in tmpfs; not physical host failure or disk power-loss proof','synthetic data only; no Stripe API, live orders, financial approval or production database'],'wal_recovery':recovery},indent=2))
