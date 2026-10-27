#!/usr/bin/env python3
"""Load the actual offsite Redis RDB with the exact production Redis image."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import shutil
import subprocess
import time

R=Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
out=R/'renewal-760adaf'
bundle=R/'redis-renewal-bundle';bundle.mkdir()
original=R/'redis-production-bundle'
(bundle/'config.json').write_bytes((original/'config.json').read_bytes())
data=R/'redis-restored-760adaf';data.mkdir(mode=0o700)
shutil.copyfile(R/'postgres-data/recovery-760adaf/valkey.rdb',data/'dump.rdb')
os.chown(data,1000,1000);os.chown(data/'dump.rdb',1000,1000);os.chmod(data/'dump.rdb',0o600)
config=json.loads((bundle/'config.json').read_text());config['root']['readonly']=True;config['root']['path']=str(original/'rootfs')
config['process'].update({'terminal':False,'user':{'uid':1000,'gid':1000},'cwd':'/data','noNewPrivileges':True,
 'args':['/usr/local/bin/redis-server','--port','0','--unixsocket','/data/redis.sock','--unixsocketperm','600','--dir','/data','--dbfilename','dump.rdb','--save','','--appendonly','no'],
 'env':['PATH=/usr/local/bin:/usr/bin:/bin'],'capabilities':{k:[] for k in ['bounding','effective','inheritable','permitted','ambient']}})
config['mounts']=[m for m in config['mounts'] if m['destination'] not in ('/sys','/data')]
config['mounts'].append({'destination':'/data','type':'bind','source':str(data),'options':['rbind','rw','nosuid','nodev']})
config['linux']['namespaces']=[{'type':n} for n in ['pid','network','ipc','uts','mount','cgroup']]
config['linux']['cgroupsPath']='/midas-t01-closure-redis-renewal'
config['linux']['resources'].update({'memory':{'limit':268435456},'cpu':{'period':100000,'quota':100000},'pids':{'limit':64}})
(bundle/'config.json').write_text(json.dumps(config,indent=2)+'\n')
runc=['runc','--root',str(R/'runc-state')];name='midas-t01-closure-redis-renewal'
with (out/'redis-restore.log').open('xb') as log:subprocess.run(runc+['run','--detach','--bundle',str(bundle),name],stdout=log,stderr=log,check=True)
try:
 for i in range(50):
  if (data/'redis.sock').exists():break
  time.sleep(.1)
 def command(args):return subprocess.check_output(runc+['exec','--user','1000:1000',name,*args],text=True).strip()
 assert command(['redis-cli','-s','/data/redis.sock','PING'])=='PONG'
 version=command(['redis-server','--version']);assert 'v=7.4.11' in version
 check=command(['redis-check-rdb','/data/dump.rdb']);assert 'RDB looks OK' in check
 before=hashlib.sha256((data/'dump.rdb').read_bytes()).hexdigest()
 receipt={'status':'PASS','checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'backup':json.loads((out/'backup.json').read_text())['created_at'],'image_index':'sha256:858f009f9709ce576febc734aa78b8f6d624b82571f9ddb6bda4377c833b3499','image_manifest':'sha256:ca0acbb137c1dc3339c8b147a58fd6f42775d4599327b50e7b116c23de501af2','version':version,'ping':'PONG','dbsize':int(command(['redis-cli','-s','/data/redis.sock','DBSIZE'])),'rdb_sha256':before,'rdb_integrity':'PASS','ports':[],'production_mounts':[],'writes_to_production':0}
finally:
 subprocess.run(runc+['kill',name,'TERM'],check=True)
 for i in range(40):
  state=json.loads(subprocess.check_output(runc+['state',name]))
  if state['status']=='stopped':break
  time.sleep(.25)
 assert state['status']=='stopped'
 subprocess.run(runc+['delete',name],check=True)
receipt['runtime_stopped']=True
(out/'redis-restore.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))
