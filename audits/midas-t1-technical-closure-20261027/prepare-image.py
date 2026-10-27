#!/usr/bin/env python3
"""Stage exact Git source and an isolated, bounded BuildKit daemon on extra disk."""
from pathlib import Path
import hashlib
import io
import json
import os
import shutil
import subprocess
import tarfile
import time

R=Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
SHA='f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5'
source=R/'e2e-work/source';context=R/'build-context-v2'
git=['git','-c','safe.directory='+str(source)]
assert subprocess.check_output(git+['rev-parse','HEAD'],cwd=source,text=True).strip()==SHA
assert shutil.disk_usage(R).free>30*1024**3
context.mkdir();(context/'source').mkdir()
archive=subprocess.check_output(git+['archive','--format=tar',SHA],cwd=source)
with tarfile.open(fileobj=io.BytesIO(archive)) as stream:stream.extractall(context/'source',filter='data')
shutil.copytree(R/'e2e-work/packages',context/'packages')
assert [str(p.relative_to(context)) for p in context.rglob('.env*')]==['source/.env.example']
tmp=R/'buildkit-tmp';tmp.mkdir()
group=Path('/sys/fs/cgroup/midas-t01-closure-buildkit');group.mkdir()
(group/'memory.max').write_text(str(8*1024**3));(group/'cpu.max').write_text('200000 100000');(group/'pids.max').write_text('1024')
config=R/'buildkit.toml'
config.write_text('root = "'+str(R/'buildkit-state')+'"\n[grpc]\n address = ["unix://'+str(R/'buildkit.sock')+'"]\n[worker.oci]\n enabled = true\n snapshotter = "native"\n gc = false\n max-parallelism = 1\n binary = "/usr/sbin/runc"\n[worker.containerd]\n enabled = false\n[cdi]\n disabled = true\n')
assert Path('/usr/sbin/runc').is_file()
def own_group(): (group/'cgroup.procs').write_text(str(os.getpid()))
with (R/'buildkit-daemon.log').open('xb') as log:
    process=subprocess.Popen([str(R/'buildkit-tools/bin/buildkitd'),'--config',str(config),'--oci-worker-net','host'],stdout=log,stderr=log,start_new_session=True,preexec_fn=own_group,env={'PATH':str(R/'buildkit-tools/bin')+':/usr/sbin:/usr/bin:/bin','TMPDIR':str(tmp),'HOME':str(R)})
for i in range(100):
    assert process.poll() is None,'PRIVATE_BUILDKIT_FAILED'
    if (R/'buildkit.sock').exists():break
    time.sleep(.1)
assert (R/'buildkit.sock').exists()
receipt={'status':'PASS','candidate':SHA,'source_tree':'7495304825927a2e70248df2fb6e4f2fef58c391','pid':process.pid,'socket':str(R/'buildkit.sock'),'root':str(R/'buildkit-state'),'cgroup':str(group),'memory_limit':8*1024**3,'cpu_limit':2,'max_parallelism':1,'shared_docker_mutated':False,'dockerfile_sha256':hashlib.sha256((context/'source/Dockerfile').read_bytes()).hexdigest(),'archive_sha256':hashlib.sha256(archive).hexdigest()}
(R/'image-preparation.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))
