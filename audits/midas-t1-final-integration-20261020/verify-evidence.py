"""Verify the sealed local evidence and immutable product commit; no network."""
from pathlib import Path
import hashlib,json,subprocess
base=Path(__file__).resolve().parent
worktree=base.parents[1]
manifest=json.loads((base/'evidence-manifest.json').read_text())
for item in manifest['evidence']:
 relative=Path(item['path'])
 assert not relative.is_absolute() and '..' not in relative.parts
 path=base/relative
 assert path.is_file() and not path.is_symlink()
 assert hashlib.sha256(path.read_bytes()).hexdigest()==item['sha256'],str(relative)
product=json.loads((base/'product-sources.json').read_text())
for item in product['files']:
 data=subprocess.check_output(['git','show',manifest['candidate']+':'+item['path']],cwd=worktree)
 assert hashlib.sha256(data).hexdigest()==item['sha256'],item['path']
 assert hashlib.sha256((worktree/item['path']).read_bytes()).hexdigest()==item['sha256'],item['path']
print(json.dumps({'status':'PASS_EVIDENCE_INTEGRITY','evidence_files':len(manifest['evidence']),'product_files':len(product['files']),'candidate':manifest['candidate'],'production_ready':False,'network_calls':0}))
