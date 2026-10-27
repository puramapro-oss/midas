#!/usr/bin/env python3
"""Create one private E2E namespace using pinned assets, without Docker."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

R=Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
work=R/'e2e-work';bundle=R/'browser-bundle'
assert (work/'source/node_modules/next/package.json').is_file()
assert subprocess.check_output(['git','status','--porcelain'],cwd=work/'source')==b''
assert os.statvfs(R).f_bavail*os.statvfs(R).f_frsize>20*1024**3
tools=work/'tools';tools.mkdir()
auth=tools/'auth';auth.mkdir()
shutil.copy2(R/'auth-bundle/rootfs/usr/local/bin/auth',auth/'auth')
shutil.copytree(R/'auth-bundle/rootfs/usr/local/etc/auth/migrations',auth/'migrations')
valkey=tools/'valkey';valkey.mkdir()
for name in ['valkey-server','valkey-cli']:shutil.copy2(R/'valkey-bundle/rootfs/usr/local/bin'/name,valkey/name)
shutil.copy2(R/'linux-backend-hook.mjs',tools/'linux-backend-hook.mjs')
for name in ['tmp','home']: (work/name).mkdir()
for parent,dirs,files in os.walk(work):
    os.chown(parent,1000,1000)
    for name in files:os.chown(Path(parent)/name,1000,1000,follow_symlinks=False)
config=json.loads((bundle/'config.json').read_text())
config['root']['readonly']=True;config['hostname']='midas-t01-e2e'
config['process'].update({'terminal':False,'user':{'uid':1000,'gid':1000},'cwd':'/work/source','noNewPrivileges':True,
    'args':['/bin/sleep','infinity'],'env':['PATH=/usr/local/bin:/usr/bin:/bin','HOME=/work/home','TMPDIR=/work/tmp','LANG=C.UTF-8','LC_ALL=C.UTF-8','PLAYWRIGHT_BROWSERS_PATH=/ms-playwright','MIDAS_AUTH_DIRECTORY=/work/tools/auth','MIDAS_VALKEY_DIRECTORY=/work/tools/valkey','NEXT_TELEMETRY_DISABLED=1'],
    'capabilities':{k:[] for k in ['bounding','effective','inheritable','permitted','ambient']},'rlimits':[{'type':'RLIMIT_NOFILE','hard':65536,'soft':65536}]})
config['mounts']=[m for m in config['mounts'] if m['destination']!='/sys']
for source,destination,writable in [(work,'/work',True),(R/'postgres-bundle-v2/rootfs/nix','/nix',False),(R/'postgrest','/tools/postgrest',False),(R/'node-bundle/rootfs/usr/local','/usr/local',False)]:
    config['mounts'].append({'destination':destination,'type':'bind','source':str(source),'options':['rbind','rw' if writable else 'ro','nosuid','nodev']})
config['mounts'].append({'destination':'/tmp','type':'tmpfs','source':'tmpfs','options':['nosuid','nodev','mode=1777','size=536870912']})
config['linux']['namespaces']=[{'type':n} for n in ['pid','network','ipc','uts','mount','cgroup']]
config['linux']['cgroupsPath']='/midas-t01-closure-e2e'
config['linux']['resources'].update({'memory':{'limit':8589934592},'cpu':{'period':100000,'quota':200000},'pids':{'limit':512}})
(bundle/'config.json').write_text(json.dumps(config,indent=2)+'\n')
runc=['runc','--root',str(R/'runc-state')]
with (R/'e2e-runtime.log').open('xb') as log:
    subprocess.run(runc+['run','--detach','--bundle',str(bundle),'midas-t01-closure-e2e'],stdout=log,stderr=log,check=True)
state=json.loads(subprocess.check_output(runc+['state','midas-t01-closure-e2e']));pid=state['pid']
namespaces={n:{'host':os.readlink('/proc/1/ns/'+n),'private':os.readlink('/proc/'+str(pid)+'/ns/'+n)} for n in ['pid','net','ipc','mnt','uts','cgroup']}
assert all(v['host']!=v['private'] for v in namespaces.values())
subprocess.run(['nsenter','-t',str(pid),'-n','ip','link','set','lo','up'],check=True)
receipt={'status':'PASS','candidate':'f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5','pid':pid,'namespaces':namespaces,'host_ports':[],'network_interfaces':['lo'],'production_mounts':[],'config_sha256':hashlib.sha256((bundle/'config.json').read_bytes()).hexdigest(),'test_adapter':'linux-backend-hook.mjs','product_source_changed':False}
(R/'e2e-runtime.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt))
