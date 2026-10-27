#!/usr/bin/env python3
"""Build an OCI candidate privately. Public build settings travel in a memfd."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import io
import shutil
import tarfile
import subprocess

R=Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
SHA='760adaf0c8192256fbff002344f119253efcc7ef'
source=R/'e2e-work/source-760adaf'; context=R/'build-context-760adaf'
git=['git','-c','safe.directory='+str(source)]
assert subprocess.check_output(git+['rev-parse','HEAD'],cwd=source,text=True).strip()==SHA
assert not subprocess.check_output(git+['status','--porcelain'],cwd=source,text=True).strip()
assert shutil.disk_usage(R).free>30*1024**3
assert shutil.disk_usage('/').free>8*1024**3
context.mkdir();(context/'source').mkdir()
archive=subprocess.check_output(git+['archive','--format=tar',SHA],cwd=source)
with tarfile.open(fileobj=io.BytesIO(archive)) as stream:stream.extractall(context/'source',filter='data')
shutil.copytree(R/'e2e-work/packages',context/'packages')
assert [str(p.relative_to(context)) for p in context.rglob('.env*')]==['source/.env.example']
os.umask(0o077)
keys={'NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY'}
values={}
for line in Path('/opt/purama/apps/midas/runtime/.env').read_text().splitlines():
    if '=' in line:
        key,value=line.split('=',1)
        if key in keys:values[key]=value
assert set(values)==keys and all(values.values()),'PUBLIC_BUILD_SETTINGS_MISSING'
fd=os.memfd_create('midas-public-build-settings',0)
os.write(fd,(''.join(k+'='+values[k]+'\n' for k in sorted(keys))).encode());os.lseek(fd,0,0)
command=[str(R/'buildkit-tools/bin/buildctl'),'--addr','unix://'+str(R/'buildkit-overlay.sock'),'build','--frontend','dockerfile.v0','--local','context='+str(R/'build-context-760adaf'),'--local','dockerfile='+str(R/'build-context-760adaf/source'),'--opt','filename=Dockerfile','--opt','platform=linux/amd64','--secret','id=midas_env,src=/proc/self/fd/'+str(fd),'--output','type=oci,dest='+str(R/'candidate-760adaf.oci.tar')+',name=purama-midas:'+SHA,'--metadata-file',str(R/'candidate-image-760adaf-metadata.json'),'--progress','plain']
try:
    with (R/'candidate-image-760adaf-build.log').open('xb') as log:
        completed=subprocess.run(command,stdout=log,stderr=log,pass_fds=(fd,),timeout=1800)
finally:os.close(fd)
receipt={'status':'PASS' if completed.returncode==0 else 'BLOCKED','exit_code':completed.returncode,'candidate':SHA,'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'production_mutations':0,'source_tree':'d543d08e257ac086a0f4b659665dea23bdf0d80a','source_archive_sha256':hashlib.sha256(archive).hexdigest(),'secrets_persisted':False}
if completed.returncode==0:
    receipt['metadata']=json.loads((R/'candidate-image-760adaf-metadata.json').read_text())
    h=hashlib.sha256()
    with (R/'candidate-760adaf.oci.tar').open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):h.update(block)
    receipt.update(archive_sha256=h.hexdigest(),archive_bytes=(R/'candidate-760adaf.oci.tar').stat().st_size)
(R/'candidate-image-760adaf.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt));raise SystemExit(completed.returncode)
