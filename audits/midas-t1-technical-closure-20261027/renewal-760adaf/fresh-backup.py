#!/usr/bin/env python3
"""Fresh encrypted backup using existing services, never a new Docker container.

All subprocess output which could contain credentials stays private. Financial
guards are checked before and after. The existing encryption script is pinned.
"""
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess

os.umask(0o077)
OUT = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027/renewal-760adaf')
OUT.mkdir(mode=0o700)
APP = Path('/opt/purama/apps/midas')
DB = 'purama-midas-supabase-db-production'
NAMES = ['purama-midas', 'purama-midas-watchdog', 'purama-midas-live-worker', 'purama-midas-analysis-worker']
IMAGE = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3'
PSQL = ['docker', 'exec', '-i', DB, 'psql', '-X', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1']
SQL = "SELECT json_build_object('halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),'risk',(SELECT md5(string_agg(row_to_json(t)::text,E'\\n' ORDER BY user_id,provider)) FROM midas.user_risk_settings t));"
def execute(args, data=None):
    p = subprocess.run(args, input=data, capture_output=True, timeout=180)
    assert p.returncode == 0, 'PRIVATE_SUBPROCESS_FAILED'
    return p.stdout
def guards():
    rows = json.loads(execute(['docker', 'inspect', *NAMES]))
    for row in rows:
        env = dict(x.split('=', 1) for x in row['Config']['Env'] if '=' in x)
        assert row['Image'] == IMAGE and row['State']['Health']['Status'] == 'healthy' and row['RestartCount'] == 0, 'SERVICE_IDENTITY_OR_HEALTH'
        assert all(env.get(k) == v for k,v in {'LIVE_TRADING_ENABLED':'false','MIDAS_D2_DECISION':'A','NIYAMA_LIVE_EXECUTION':'DENIED'}.items()), 'RUNTIME_GUARD'
    risk = json.loads(execute(PSQL, SQL.encode()))
    assert risk['halt'] is True, 'GLOBAL_HALT'
    return risk
def capture(target, args):
    with target.open('xb') as f:
        p = subprocess.run(args, stdout=f, stderr=subprocess.PIPE, timeout=180)
    assert p.returncode == 0 and target.stat().st_size > 0, 'BACKUP_COMMAND_FAILED'

try:
    before = guards()
    assert os.statvfs('/').f_bavail * os.statvfs('/').f_frsize > 8 * 1024**3, 'ROOT_DISK_RESERVE'
    timestamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    target = APP / 'backups' / timestamp
    target.mkdir(mode=0o700)
    assert not target.is_symlink()
    capture(target/'postgres.dump', ['docker','exec',DB,'pg_dump','-U','postgres','-d','postgres','-Fc'])
    capture(target/'roles.sql', ['docker','exec',DB,'pg_dumpall','-U','supabase_admin','--roles-only','--no-role-passwords'])
    capture(target/'graphql-bootstrap.sql', PSQL + ['-c', "SELECT pg_get_functiondef('graphql_public.graphql(text,text,jsonb,jsonb)'::regprocedure);"])
    capture(target/'configuration.tar', ['tar','-C',str(APP),'-cf','-','runtime/.env','runtime/valkey.password','runtime/valkey.acl','production/supabase/runtime.conf','production/supabase/google-oauth.secret'])
    # --rdb - sends bytes to stdout. No destination or process is created in the
    # production container; credentials never enter arguments or tool output.
    capture(target/'valkey.rdb', ['docker','exec','purama-midas-valkey','sh','-ec','REDISCLI_AUTH="$(sed -n "1p" /run/secrets/valkey_password)" redis-cli --no-auth-warning --user midas -h 127.0.0.1 --rdb -'])
    assert (target/'valkey.rdb').read_bytes()[:5] == b'REDIS', 'INVALID_RDB_HEADER'
    names = ['postgres.dump','roles.sql','graphql-bootstrap.sql','configuration.tar','valkey.rdb']
    hashes = {name: hashlib.sha256((target/name).read_bytes()).hexdigest() for name in names}
    (target/'SHA256SUMS').write_text(''.join(hashes[name]+'  '+str(target/name)+'\n' for name in names))
    encryption = APP/'ops/releases/2c792e5556b541478ba574d1f37f06661ac899e3/encrypt-production-backup.sh'
    expected = (OUT.parent/'encryption-script.sha256').read_text().strip()
    assert hashlib.sha256(encryption.read_bytes()).hexdigest() == expected, 'ENCRYPTION_SCRIPT_DRIFT'
    execute(['bash',str(encryption),str(target)])
    items = [{'file':name+'.cms','plain':hashes[name],'cipher':hashlib.sha256((target/(name+'.cms')).read_bytes()).hexdigest(),'bytes':(target/(name+'.cms')).stat().st_size} for name in names]
    after = guards()
    assert before == after, 'FINANCIAL_GUARD_CHANGED'
    receipt = {'status':'PASS_BACKUP_ENCRYPTED','path':str(target),'created_at':timestamp,'items':items,'guard_fingerprint_unchanged':True,'services_healthy':4,'production_image':IMAGE,'docker_containers_created':0,'orders_sent':0,'restore':'NOT_TESTED','offsite':'NOT_TESTED'}
except Exception as error:
    receipt = {'status':'BLOCKED','stage':'fresh_backup','error_class':type(error).__name__,'reason':str(error) if isinstance(error,AssertionError) else 'PRIVATE_DETAILS_WITHHELD'}
(OUT/'backup.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt,indent=2))
raise SystemExit(0 if receipt['status']=='PASS_BACKUP_ENCRYPTED' else 1)
