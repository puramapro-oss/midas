"""Bounded read-only OVH capacity and MIDAS guard probe. No credentials output."""
import datetime,json,os,subprocess
names=['purama-midas','purama-midas-watchdog','purama-midas-live-worker','purama-midas-analysis-worker']
rows=json.loads(subprocess.check_output(['docker','inspect','--size',*names],text=True))
services=[]
for row in rows:
 env=dict(x.split('=',1) for x in row['Config']['Env'] if '=' in x)
 services.append({'name':row['Name'],'image_tag':row['Config']['Image'],'image_id':row['Image'],'status':row['State']['Status'],'health':row['State'].get('Health',{}).get('Status'),'restart_count':row['RestartCount'],'writable_bytes':row.get('SizeRw',0),'guards':{name:env.get(name,'UNSET') for name in ['LIVE_TRADING_ENABLED','MIDAS_D2_DECISION','NIYAMA_LIVE_EXECUTION']}})
df=subprocess.check_output(['df','-B1','/'],text=True).splitlines(); free=int(df[-1].split()[3])
mem={}
with open('/proc/meminfo') as f:
 for line in f:
  name=line.split(':')[0]
  if name in ('MemTotal','MemAvailable','SwapTotal','SwapFree'):mem[name]=line.split(':')[1].strip()
pipeline=2300588032;backup=1495977;layers=sum(x['writable_bytes'] for x in services);logs=78643200;reserve=8589934592
peak=pipeline+backup+layers+logs
print(json.dumps({'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'df_h':subprocess.check_output(['df','-h','/'],text=True),'free_bytes':free,'cpu_count':os.cpu_count(),'load_average':os.getloadavg(),'memory':mem,'services':services,'capacity':{'historical_pipeline_envelope_bytes':pipeline,'backup_allowance_bytes':backup,'rollback_layers_bytes':layers,'logs_bytes':logs,'peak_increment_bytes':peak,'minimum_operating_reserve_bytes':reserve,'required_free_bytes':peak+reserve,'headroom_bytes':free-peak-reserve,'formal_envelope_pass':free>=peak+reserve,'exact_candidate_peak_verified':False},'writes':0,'orders':0},indent=2))
