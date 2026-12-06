import datetime,json,shutil,subprocess
from pathlib import Path
root=Path('/opt/purama/apps/midas')
sha='f630067fcbf7a4e51aa8a111da992094e26216e5'
paths=[]
for rel in ('source/node_modules','source/.next','source/.turbo'):
 p=root/'releases'/sha/rel
 paths.append({'path':str(p),'exists':p.exists(),'symlink':p.is_symlink(),
 'du_bytes':int(subprocess.check_output(['du','-x','-B1','-s',str(p)],text=True).split()[0]) if p.exists() else 0})
rows=[json.loads(line) for line in subprocess.check_output(['docker','buildx','du','--format','json'],text=True).splitlines()]
recent=[]
for row in rows:
 if not row.get('CreatedAt','').startswith('2026-10-20 '):continue
 description=row.get('Description','')
 recent.append({**{k:row.get(k) for k in ('ID','Size','CreatedAt','LastUsedAt','Shared','Reclaimable','Parents')},
 'midas_label':'midas' in description.lower(),'midas_build_command':'NEXT_PRIVATE_STANDALONE=true npm run build' in description,
 'kind': 'midas_build' if 'NEXT_PRIVATE_STANDALONE=true npm run build' in description else ('source_copy' if description.startswith('COPY ') else 'other'),
 'deletion_authorized':False})
print(json.dumps({'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'free_bytes':shutil.disk_usage(root).free,
 'release_cache_paths':paths,'recent_buildkit_metadata':recent,'writes':0},indent=2))
