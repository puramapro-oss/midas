import subprocess,json
id='mpx8npiizo4su8nn52y2t3g0e';out=[]
for filters in [['id='+id],['id='+id,'private'],['id='+id,'shared=false'],['id='+id,'inuse=false']]:
 args=['docker','buildx','du','--format','{{json .}}']
 for f in filters: args+=['--filter',f]
 p=subprocess.run(args,text=True,capture_output=True,timeout=60)
 rows=[json.loads(s) for s in p.stdout.splitlines() if s.strip()] if p.returncode==0 else []
 out.append({'filters':filters,'exit_code':p.returncode,'selected_ids':[r['ID'] for r in rows],'records':[{'id':r['ID'],'shared':r['Shared'],'reclaimable':r['Reclaimable']} for r in rows]})
print(json.dumps({'operation':'du only; no prune','results':out},indent=2))
