#!/usr/bin/env python3
"""Qualify the exact loaded candidate without network access or runtime secrets."""

from __future__ import annotations

import json
from pathlib import Path
import subprocess


SHA = "6356c2b9478bc730523c72c98f6a9f53a164e825"
IMAGE_ID = "sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3"
SSH = [
    "ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=10", "purama-ovh",
]


def main() -> None:
    base = Path(__file__).resolve().parent
    remote = f'''import datetime,hashlib,json,shutil,subprocess,time
from pathlib import Path
sha={SHA!r}
expected_image={IMAGE_ID!r}
tag='purama-midas:'+sha
root=Path('/srv/purama-data/midas-candidate-builds')/sha
archive=root/'output'/('purama-midas-'+sha+'.docker.tar')
reserve=8*1024**3
names=['purama-midas','purama-midas-watchdog','purama-midas-live-worker','purama-midas-analysis-worker']
def run(args,check=True):
 return subprocess.run(args,check=check,text=True,capture_output=True)
build=json.loads((root/'build-receipt.json').read_text())
with archive.open('rb') as stream: archive_hash=hashlib.file_digest(stream,'sha256').hexdigest()
assert archive_hash==build['archive_sha256'], 'ARCHIVE_HASH_MISMATCH'
inspect=json.loads(run(['docker','image','inspect',tag]).stdout)[0]
assert inspect['Id']==expected_image, 'IMAGE_ID_MISMATCH'
assert inspect['Config']['Labels']['org.opencontainers.image.revision']==sha, 'REVISION_LABEL_MISMATCH'
assert 'LIVE_TRADING_ENABLED=false' in inspect['Config']['Env'], 'IMAGE_GUARD_MISSING'
assert shutil.disk_usage('/').free>=reserve, 'ROOT_RESERVE_BREACHED'
before={{row['Name'].lstrip('/'):row for row in json.loads(run(['docker','inspect',*names]).stdout)}}
assert set(before)==set(names), 'SERVICE_SCOPE_MISMATCH'
assert all(row['State']['Running'] and row['State']['Health']['Status']=='healthy' for row in before.values()), 'BASELINE_UNHEALTHY'
assert all(row['Config']['Image']=='purama-midas:a0cb6abf18f863d7ef9c72e4649973aebff36099' for row in before.values()), 'BASELINE_IMAGE_DRIFT'
node=run(['docker','run','--rm','--network','none','--entrypoint','node',tag,'--version']).stdout.strip()
assert node=='v24.22.0', 'NODE_VERSION_MISMATCH'
for script in ('/app/live-worker.mjs','/app/analysis-worker.mjs','/app/watchdog.mjs'):
 run(['docker','run','--rm','--network','none','--entrypoint','node',tag,'--check',script])
tests=run(['docker','run','--rm','--network','none',
 '--mount','type=bind,src='+str(root/'context/source/deploy/ovh')+',dst=/test,readonly',
 '--entrypoint','node',tag,'--test','/test/live-worker.test.mjs']).stdout
assert 'pass 3' in tests and 'fail 0' in tests, 'LIVE_WORKER_TESTS_FAILED'
smoke='midas-candidate-smoke-'+sha[:7]
assert run(['docker','container','inspect',smoke],check=False).returncode!=0, 'SMOKE_CONTAINER_CONFLICT'
try:
 run(['docker','run','--detach','--name',smoke,'--network','none','--read-only',
      '--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=16m','--env','LIVE_TRADING_ENABLED=false',
      '--env','NIYAMA_LIVE_EXECUTION=DENIED',tag])
 for _ in range(60):
  probe=run(['docker','exec',smoke,'node','-e',
   "fetch('http://127.0.0.1:3000/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"],check=False)
  if probe.returncode==0: break
  state=run(['docker','inspect','--format','{{{{.State.Status}}}}',smoke]).stdout.strip()
  assert state=='running', 'APP_SMOKE_EXITED'
  time.sleep(1)
 else: raise RuntimeError('APP_SMOKE_TIMEOUT')
 smoke_row=json.loads(run(['docker','inspect',smoke]).stdout)[0]
 smoke_env=dict(item.split('=',1) for item in smoke_row['Config']['Env'] if '=' in item)
 assert smoke_row['HostConfig']['NetworkMode']=='none' and smoke_row['HostConfig']['ReadonlyRootfs'], 'SMOKE_ISOLATION_DRIFT'
 assert smoke_env.get('LIVE_TRADING_ENABLED')=='false' and smoke_env.get('NIYAMA_LIVE_EXECUTION')=='DENIED', 'SMOKE_GUARD_DRIFT'
finally:
 run(['docker','rm','--force',smoke],check=False)
after={{row['Name'].lstrip('/'):row for row in json.loads(run(['docker','inspect',*names]).stdout)}}
assert all(row['State']['Running'] and row['State']['Health']['Status']=='healthy' for row in after.values()), 'SERVICES_CHANGED'
assert all(after[name]['Id']==before[name]['Id'] and after[name]['RestartCount']==before[name]['RestartCount'] for name in names), 'SERVICES_CHANGED'
receipt={{
 'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),
 'status':'PASS_LOADED_IMAGE_QUALIFICATION','candidate':sha,'image_id':inspect['Id'],
 'archive_sha256':archive_hash,'archive_bytes':archive.stat().st_size,'image_size_bytes':inspect['Size'],
 'node_version':node,'app_status_smoke':'PASS','live_worker_tests':{{'pass':3,'fail':0}},
 'worker_syntax_checks':3,'smoke_network_mode':'none','smoke_read_only':True,
 'live_trading_enabled':False,'niyama_live_execution':'DENIED',
 'production_services_unchanged':True,'production_services_healthy':4,
 'migrations_run':0,'orders_sent':0,'root_free_bytes':shutil.disk_usage('/').free,
 'data_free_bytes':shutil.disk_usage('/srv/purama-data').free,'operating_reserve_bytes':reserve,
}}
(root/'qualification-receipt.json').write_text(json.dumps(receipt,sort_keys=True)+'\\n')
print(json.dumps(receipt,sort_keys=True))
'''
    completed = subprocess.run(
        SSH + ["python3", "-B", "-"], input=remote, text=True,
        capture_output=True,
    )
    if completed.returncode != 0:
        raise SystemExit("loaded-image qualification failed; no PASS receipt written")
    receipt = json.loads(completed.stdout)
    (base / "qualification-receipt.json").write_text(
        json.dumps(receipt, indent=2, sort_keys=True) + "\n"
    )
    print(json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    main()
