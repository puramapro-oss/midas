import json,subprocess,shutil,datetime,os
from pathlib import Path
r=Path('/opt/purama/apps/midas')
images=json.loads(subprocess.check_output(['docker','image','ls','--format','json'],text=True).join([])) if False else [json.loads(x) for x in subprocess.check_output(['docker','image','ls','--no-trunc','--format','json'],text=True).splitlines()]
postgres=[{k:x.get(k) for k in ('Repository','Tag','ID','Size')} for x in images if 'postgres' in x.get('Repository','')]
containers=subprocess.check_output(['docker','ps','-a','--no-trunc','--format','{{json .}}'],text=True).splitlines()
cs=[{k:x.get(k) for k in ('Names','Image','State','Status','ID')} for x in map(json.loads,containers)]
mem={line.split(':',1)[0]:line.split(':',1)[1].strip() for line in Path('/proc/meminfo').read_text().splitlines()}
out={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'free_bytes':shutil.disk_usage(r).free,'required_build_bytes':10970698665,'deficit':max(0,10970698665-shutil.disk_usage(r).free),'memory':{k:mem[k] for k in ('MemAvailable','MemTotal')},'load':os.getloadavg(),'postgres_images':postgres,'containers':cs,'fallback_image_present':any(x.get('Repository')=='purama-midas' and x.get('Tag')=='5cad23907f92c1321b2aedb5781a5c4fb79f830f' for x in images),'fallback_release_present':(r/'releases/5cad23907f92c1321b2aedb5781a5c4fb79f830f').exists(),'writes':0}
print(json.dumps(out,indent=2))
