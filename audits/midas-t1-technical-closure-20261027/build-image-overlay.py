#!/usr/bin/env python3
"""Build an OCI candidate privately. Public build settings travel in a memfd."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import subprocess

R=Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
SHA='f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5'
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
command=[str(R/'buildkit-tools/bin/buildctl'),'--addr','unix://'+str(R/'buildkit-overlay.sock'),'build','--frontend','dockerfile.v0','--local','context='+str(R/'build-context-v2'),'--local','dockerfile='+str(R/'build-context-v2/source'),'--opt','filename=Dockerfile','--opt','platform=linux/amd64','--secret','id=midas_env,src=/proc/self/fd/'+str(fd),'--output','type=oci,dest='+str(R/'candidate-f6-overlay.oci.tar')+',name=purama-midas:'+SHA,'--metadata-file',str(R/'candidate-image-overlay-metadata.json'),'--progress','plain']
try:
    with (R/'candidate-image-overlay-build.log').open('xb') as log:
        completed=subprocess.run(command,stdout=log,stderr=log,pass_fds=(fd,),timeout=1800)
finally:os.close(fd)
receipt={'status':'PASS' if completed.returncode==0 else 'BLOCKED','exit_code':completed.returncode,'candidate':SHA,'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'production_mutations':0,'secrets_persisted':False}
if completed.returncode==0:
    receipt['metadata']=json.loads((R/'candidate-image-overlay-metadata.json').read_text())
    h=hashlib.sha256()
    with (R/'candidate-f6-overlay.oci.tar').open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):h.update(block)
    receipt.update(archive_sha256=h.hexdigest(),archive_bytes=(R/'candidate-f6-overlay.oci.tar').stat().st_size)
(R/'candidate-image-overlay.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt));raise SystemExit(completed.returncode)
