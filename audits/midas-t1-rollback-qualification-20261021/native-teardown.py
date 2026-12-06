"""Remove only the exact T1 ephemeral fixture after evidence has been captured."""
import subprocess, json, datetime, shutil
NAME='midas-t1-ledger-native-20261021'

def run(args):
    p=subprocess.run(args,text=True,capture_output=True,timeout=45)
    if p.returncode: raise RuntimeError(p.stderr[:1000])
    return p.stdout.strip()

def inventory():
    ids=run(['docker','ps','-aq']).split()
    values=json.loads(run(['docker','inspect',*ids])) if ids else []
    return values,sorted([{'id':x['Id'],'name':x['Name'],'status':x['State']['Status'],
        'image':x['Image'],'restart':x['RestartCount'],'started':x['State']['StartedAt']}
        for x in values],key=lambda x:x['name'])

fixture=json.loads(run(['docker','inspect',NAME]))[0]
assert fixture['Id']==SETUP['container_id']
assert fixture['Config']['Labels']['midas.t1.qualification']=='rollback-20261021'
assert fixture['Image']==SETUP['image']
assert not fixture['Mounts'] and fixture['HostConfig']['NetworkMode']=='none'
assert fixture['HostConfig']['ReadonlyRootfs']
run(['docker','exec','--user','postgres',NAME,'pg_ctl','-D','/tmp/t1-pg','-m','fast','-w','stop'])
run(['docker','stop','-t','10',fixture['Id']])
run(['docker','rm',fixture['Id']])
values,after=inventory()
volumes=run(['docker','volume','ls','-q']).splitlines()
expected={'purama-midas','purama-midas-watchdog','purama-midas-live-worker','purama-midas-analysis-worker'}
services=[]
for x in values:
    if x['Name'].lstrip('/') not in expected: continue
    env=dict(v.split('=',1) for v in x['Config']['Env'] if '=' in v)
    services.append({'name':x['Name'],'health':x['State'].get('Health',{}).get('Status'),
        'image_id':x['Image'],'restart_count':x['RestartCount'],
        'guards':{k:env.get(k) for k in ['LIVE_TRADING_ENABLED','MIDAS_D2_DECISION','NIYAMA_LIVE_EXECUTION']}})
guards= len(services)==4 and all(x['health']=='healthy' and x['guards']=={
    'LIVE_TRADING_ENABLED':'false','MIDAS_D2_DECISION':'A','NIYAMA_LIVE_EXECUTION':'DENIED'} for x in services)
free=shutil.disk_usage('/opt/purama/apps/midas').free
protected_images={
    'production':'sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f',
    'integrated_candidate':'sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c',
}
for expected_id in protected_images.values():
    assert run(['docker','image','inspect',expected_id,'--format','{{.Id}}'])==expected_id
print(json.dumps({'time':datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'fixture_removed':True,'removed_id':fixture['Id'],'other_containers_unchanged':after==SETUP['before_containers'],
    'volumes_unchanged':volumes==SETUP['before_volumes'],'services':services,'guards_pass':guards,
    'free_bytes':free,'build_required_bytes':10970698665,'build_deficit_bytes':max(0,10970698665-free),
    'deployed':False,'real_orders_or_payments':0,'production_sql_executed':False,
    'protected_images_preserved':protected_images,
    'after_containers':after},indent=2))
