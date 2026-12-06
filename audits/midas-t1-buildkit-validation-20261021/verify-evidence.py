"""Local proof verification only. Never executes cleanup or Docker commands."""
import hashlib, importlib.util, json, sys
from pathlib import Path

sys.dont_write_bytecode=True
base=Path(__file__).resolve().parent
seal=json.loads((base/'evidence-sha256.json').read_text())
files={str(f.relative_to(base)) for f in base.rglob('*') if f.is_file() and f.name!='evidence-sha256.json'}
assert set(seal)==files,'EVIDENCE_SET_CHANGED'
for name,digest in seal.items():
    f=base/name
    assert not f.is_symlink() and hashlib.sha256(f.read_bytes()).hexdigest()==digest,name
spec=importlib.util.spec_from_file_location('t1_cache_assessment',base/'assess-caches.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
assessment=module.assess_t1_cache_release(base)
assert assessment==json.loads((base/'approval.json').read_text())
tests=json.loads((base/'assessment-tests.json').read_text())
assert tests['status']=='PASS' and tests['count']==len(tests['checks'])==11
assert all(x['pass'] for x in tests['checks'])
assert assessment['deletions']==assessment['service_changes']==assessment['writes_on_ovh']==0
print(json.dumps({'status':'PASS_EVIDENCE_INTEGRITY','sealed_files':len(seal),
    'approved_ids':[x['id'] for x in assessment['approved']],
    'approved_record_bytes':assessment['capacity']['approved_record_bytes'],
    'validation_checks':11,'remote_calls':0,'deletions':0}))
