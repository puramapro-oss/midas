#!/usr/bin/env python3
"""Build the pinned MIDAS image with BuildKit state and output on /srv."""

from __future__ import annotations

import json
from pathlib import Path
import subprocess


SHA = "6356c2b9478bc730523c72c98f6a9f53a164e825"
BUILDKIT_IMAGE = "sha256:98cc6a3fc46220d00f8224ae483f3274fc874e9be8d7dd1e2e2c5481209228b5"
SSH = [
    "ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=10", "purama-ovh",
]


def main() -> None:
    base = Path(__file__).resolve().parent
    remote = f'''import datetime,hashlib,json,os,re,shutil,subprocess,time
from pathlib import Path
sha={SHA!r}
buildkit_image={BUILDKIT_IMAGE!r}
root=Path('/srv/purama-data/midas-candidate-builds')/sha
context=root/'context'
state=root/'buildkit-state'
output=root/'output'
runtime_env=Path('/opt/purama/apps/midas/runtime/.env')
builder='midas-buildkit-'+sha[:12]
reserve=8*1024**3
stop_threshold=reserve+64*1024**2
def containers():
 return subprocess.check_output(['docker','ps','-a','--no-trunc','--format','{{{{.ID}}}} {{{{.Names}}}} {{{{.Image}}}} {{{{.State}}}}'],text=True)
try:
 os.umask(0o077)
 stage=json.loads((context/'stage-receipt.json').read_text())
 assert stage['status']=='PASS_IMMUTABLE_STAGE' and stage['candidate']==sha, 'STAGE_RECEIPT_INVALID'
 assert runtime_env.is_file() and not runtime_env.is_symlink(), 'RUNTIME_ENV_INVALID'
 env_hash=hashlib.sha256(runtime_env.read_bytes()).digest()
 free_root=shutil.disk_usage('/').free
 assert free_root>=stop_threshold, 'ROOT_RESERVE_INSUFFICIENT'
 assert shutil.disk_usage('/srv/purama-data').free>=20*1024**3, 'DATA_DISK_PRESSURE'
 image_id=subprocess.check_output(['docker','image','inspect',buildkit_image,'--format','{{{{.Id}}}}'],text=True).strip()
 assert image_id==buildkit_image, 'BUILDKIT_IMAGE_MISMATCH'
 before=containers()
 existing=subprocess.run(['docker','container','inspect',builder],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 assert existing.returncode!=0, 'BUILDER_ALREADY_EXISTS'
 state.mkdir(mode=0o700)
 output.mkdir(mode=0o700)
 artifact=output/('purama-midas-'+sha+'.docker.tar')
 assert not artifact.exists(), 'IMAGE_ARCHIVE_ALREADY_EXISTS'
 subprocess.run([
  'docker','run','--detach','--name',builder,'--privileged','--restart=no',
  '--log-driver','none',
  '--mount',f'type=bind,src={{state}},dst=/var/lib/buildkit',
  '--mount',f'type=bind,src={{context}},dst=/workspace,readonly',
  '--mount',f'type=bind,src={{output}},dst=/output',
  '--mount',f'type=bind,src={{runtime_env}},dst=/run/secrets/midas_env,readonly',
  buildkit_image,'--addr','unix:///run/buildkit/buildkitd.sock'
 ],check=True,stdout=subprocess.DEVNULL)
 for _ in range(60):
  ready=subprocess.run(['docker','exec',builder,'buildctl','debug','workers'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  if ready.returncode==0: break
  time.sleep(1)
 else: raise RuntimeError('BUILDKIT_NOT_READY')
 log=output/'build.log'
 command=[
  'docker','exec',builder,'buildctl','build','--progress=plain',
  '--frontend=dockerfile.v0','--local','context=/workspace','--local','dockerfile=/workspace/source',
  '--opt','filename=Dockerfile','--opt','label:org.opencontainers.image.revision='+sha,
  '--secret','id=midas_env,src=/run/secrets/midas_env',
  '--output','type=docker,name=purama-midas:'+sha+',dest=/output/'+artifact.name,
 ]
 minimum=free_root
 started=time.monotonic()
 with log.open('xb') as stream:
  process=subprocess.Popen(command,stdout=stream,stderr=subprocess.STDOUT)
  while process.poll() is None:
   current=shutil.disk_usage('/').free
   minimum=min(minimum,current)
   if current<reserve:
    process.terminate()
    process.wait(timeout=30)
    raise RuntimeError('ROOT_RESERVE_BREACHED')
   time.sleep(2)
 assert process.returncode==0, 'ISOLATED_BUILD_FAILED'
 subprocess.run(['docker','stop','--time','20',builder],check=True,stdout=subprocess.DEVNULL)
 assert artifact.is_file() and artifact.stat().st_size>0, 'IMAGE_ARCHIVE_MISSING'
 archive_sha=hashlib.sha256()
 with artifact.open('rb') as stream:
  while chunk:=stream.read(4*1024*1024): archive_sha.update(chunk)
 assert hashlib.sha256(runtime_env.read_bytes()).digest()==env_hash, 'RUNTIME_ENV_CHANGED'
 after_lines=[line for line in containers().splitlines() if (' '+builder+' ') not in (' '+line+' ')]
 before_lines=before.splitlines()
 assert after_lines==before_lines, 'APPLICATION_CONTAINERS_CHANGED'
 receipt={{
  'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),
  'status':'PASS_ISOLATED_BUILD','candidate':sha,'buildkit_image':buildkit_image,
  'archive':str(artifact),'archive_sha256':archive_sha.hexdigest(),
  'archive_bytes':artifact.stat().st_size,'minimum_root_free_bytes':minimum,
  'root_free_bytes':shutil.disk_usage('/').free,'data_free_bytes':shutil.disk_usage('/srv/purama-data').free,
  'operating_reserve_bytes':reserve,'runtime_env_unchanged':True,
  'application_containers_unchanged':True,'builder_container':builder,
  'elapsed_seconds':round(time.monotonic()-started),'deployed':False,'migrations_run':0,'orders_sent':0,
 }}
 (root/'build-receipt.json').write_text(json.dumps(receipt,sort_keys=True)+'\\n')
 print(json.dumps(receipt,sort_keys=True))
except Exception as error:
 subprocess.run(['docker','stop','--time','5',builder],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 reason=str(error) if isinstance(error,(AssertionError,RuntimeError)) else None
 if reason is not None and not re.fullmatch('[A-Z_]{1,80}',reason): reason=None
 print(json.dumps({{'status':'BLOCKED_BUILD','reason':reason,'error_class':type(error).__name__,
                    'details_withheld':True,'deployed':False,'migrations_run':0,'orders_sent':0}}))
 raise SystemExit(1)
'''
    completed = subprocess.run(
        SSH + ["python3", "-B", "-"], input=remote, text=True, check=True,
        capture_output=True,
    )
    receipt = json.loads(completed.stdout)
    (base / "build-receipt.json").write_text(json.dumps(receipt, indent=2, sort_keys=True) + "\n")
    print(json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    main()
