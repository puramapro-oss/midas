"""Local negative controls for the cache-owner allowlist. No SSH or Docker calls."""
import copy, importlib.util, json
from pathlib import Path

base=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('t1_cache_assessment',base/'assess-caches.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
original=json.loads((base/'final-metadata.json').read_text())
target='mpx8npiizo4su8nn52y2t3g0e'
checks=[]
positive=module.assess_t1_cache_release(base)
assert [x['id'] for x in positive['approved']]==module.APPROVAL_IDS
assert all(not x['deletion_approved'] for x in positive['classification'] if x['id'] not in module.APPROVAL_IDS)
checks.append({'name':'exact_two_ids_only_342_denied','pass':True})
cases=['shared','in_use','size_drift','usage_drift','missing_record','new_child',
       'protected_image_drift','active_service_drift','concurrent_build','description_drift']
for case in cases:
    sample=copy.deepcopy(original)
    du=next(x for x in sample['du'] if x['ID']==target)
    raw=next(x for x in sample['engine_build_cache'] if x['ID']==target)
    if case=='shared':du['Shared']=True
    elif case=='in_use':raw['InUse']=True
    elif case=='size_drift':raw['Size']+=1
    elif case=='usage_drift':raw['UsageCount']+=1
    elif case=='missing_record':sample['du'].remove(du)
    elif case=='new_child':next(x for x in sample['du'] if x['ID'] not in module.APPROVAL_IDS)['Parents']=[target]
    elif case=='protected_image_drift':sample['protected_images'][0]['id']='sha256:'+'0'*64
    elif case=='active_service_drift':sample['services'][0]['guards']['LIVE_TRADING_ENABLED']='true'
    elif case=='concurrent_build':sample['maintenance']=[{'pid':1,'name':'docker-buildx'}]
    elif case=='description_drift':du['description_sha256']='0'*64
    try:module.assess_t1_cache_release(base,sample)
    except (AssertionError,StopIteration,KeyError):checks.append({'name':'reject_'+case,'pass':True})
    else:raise AssertionError('UNSAFE_APPROVAL:'+case)
report={'status':'PASS','count':len(checks),'checks':checks,'remote_calls':0,'deletions':0}
(base/'assessment-tests.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({'status':'PASS','checks':len(checks),'remote_calls':0,'deletions':0}))
