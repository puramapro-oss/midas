"""Remote, isolated PostgreSQL fixture; no production credentials or volumes."""
import json, subprocess, time, datetime

NAME = 'midas-t1-ledger-native-20261021'
IMAGE = 'sha256:af083ef64d0408c8f098ee6f5c364a59b26f36fbc0f3a334a62c5c1d57362e9b'
LABEL = 'midas.t1.qualification=rollback-20261021'

def run(args, data=None):
    p = subprocess.run(args, input=data, text=True, capture_output=True, timeout=90)
    if p.returncode:
        raise RuntimeError(str(args[:4]) + ': ' + p.stderr[:1600])
    return p.stdout.strip()

def containers():
    ids = run(['docker','ps','-aq']).split()
    values = json.loads(run(['docker','inspect',*ids])) if ids else []
    return sorted([{'id':x['Id'], 'name':x['Name'], 'status':x['State']['Status'],
        'image':x['Image'], 'restart':x['RestartCount'], 'started':x['State']['StartedAt']}
        for x in values], key=lambda x:x['name'])

before = containers()
assert not any(x['name'] == '/'+NAME for x in before), 'named resource already exists'
meta = json.loads(run(['docker','image','inspect',IMAGE]))[0]
assert not meta['Config'].get('Volumes'), 'implicit volumes prohibited'
mem = int(next(x.split()[1] for x in open('/proc/meminfo') if x.startswith('MemAvailable:')))
assert mem > 4*1024*1024, 'insufficient RAM'
before_volumes = run(['docker','volume','ls','-q']).splitlines()
args = ['docker','run','-d','--name',NAME,'--label',LABEL,'--network','none',
    '--read-only','--user','postgres','--cap-drop','ALL','--security-opt','no-new-privileges',
    '--memory','1g','--cpus','1','--pids-limit','128','--shm-size','64m','--log-driver','none',
    '--tmpfs','/tmp:rw,nosuid,nodev,size=512m,mode=1777','--entrypoint','/bin/sh',IMAGE,
    '-c','trap "exit 0" TERM INT; while :; do sleep 1; done']
cid = run(args)
prefix = ['docker','exec','--user','postgres',NAME]
paths = run(prefix+['sh','-c','command -v postgres initdb pg_ctl psql pg_dump pg_restore'])
init = run(prefix+['initdb','-D','/tmp/t1-pg','-A','trust','-U','postgres','--no-locale'])
opts = "-c listen_addresses='' -c unix_socket_directories=/tmp -c max_connections=40 -c shared_buffers=32MB -c fsync=on -c full_page_writes=on -c synchronous_commit=on"
start = run(prefix+['pg_ctl','-D','/tmp/t1-pg','-l','/tmp/postgres.log','-o',opts,'-w','start'])
sql = "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN; CREATE DATABASE qualification;"
run(['docker','exec','-i','--user','postgres',NAME,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','/tmp','-U','postgres','-d','postgres'],sql)
state = json.loads(run(['docker','inspect',NAME]))[0]
assert state['HostConfig']['NetworkMode']=='none'
assert state['HostConfig']['ReadonlyRootfs'] is True
assert all(m['Type']=='tmpfs' for m in state['Mounts']), 'non-tmpfs mount'
result = {'time':datetime.datetime.now(datetime.timezone.utc).isoformat(), 'container_id':cid,
    'container':NAME,'image':IMAGE,'paths':paths.splitlines(),'before_containers':before,
    'before_volumes':before_volumes,'mem_available_kib_before':mem,'init_success':True,
    'postgres_started':True,'network':'none','rootfs_readonly':True,'user':state['Config']['User'],
    'mounts':state['Mounts'],'database':'qualification','real_secrets_used':False,
    'real_payments_or_orders':False,'settings':opts}
print(json.dumps(result,indent=2))
