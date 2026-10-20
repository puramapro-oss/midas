import subprocess,json,datetime,shutil
items=[]
for id in ['mpx8npiizo4su8nn52y2t3g0e','ryht6aldobynew1x4x4yvhfy7']:
 command=['docker','buildx','du','--filter','id='+id,'--format','{{json .}}']
 p=subprocess.run(command,text=True,capture_output=True,timeout=60)
 assert p.returncode==0,'READ_FILTER_FAILED'
 rows=[json.loads(s) for s in p.stdout.splitlines() if s.strip()]
 assert len(rows)==1 and rows[0]['ID']==id,'FILTER_NOT_EXACT'
 x=rows[0];assert not x['Shared'] and x['Reclaimable']
 items.append({'command':command,'selected_ids':[r['ID'] for r in rows],'shared':x['Shared'],'reclaimable':x['Reclaimable'],'parents':x['Parents'],'size_formatted':x['Size']})
free=shutil.disk_usage('/opt/purama/apps/midas').free
print(json.dumps({'time':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'PASS_READ_ONLY_EXACT_ID_FILTERS','filters':items,'free_bytes':free,'required_bytes':10970698665,'deficit_bytes':max(0,10970698665-free),'deletions':0,'writes':0},indent=2))
