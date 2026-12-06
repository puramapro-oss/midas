"""Owner assessment only. This program cannot delete or mutate remote resources."""
import collections, datetime, hashlib, json
from pathlib import Path

APPROVAL_IDS=['mpx8npiizo4su8nn52y2t3g0e','ryht6aldobynew1x4x4yvhfy7']
RESERVED_IDS=['slvnm7zj8gapet5t7l5khf43j','gi4cif7gztsjbs6oleskpk6ym',
    'zl44g2y2eeg5a54s77e2o0mfu','kjzw2k7ubk9p47whai06xzllh',
    'vrzwo4ye782hngy4gy58y8de4','o3wzxa0g7jki38ernqafwypct','1snir942k7acg5b9dc4m16dtk']
CANDIDATE='ec8f1526d9c0a4673dc6836bd8135b24aa3348c3'
FALLBACK='5cad23907f92c1321b2aedb5781a5c4fb79f830f'

def assess_t1_cache_release(base,final=None):
    read=lambda name:json.loads((base/name).read_text())
    initial=read('fresh-metadata.json');final=final or read('final-metadata.json')
    provenance=read('candidate-provenance.json');sources=read('source-comparison.json')
    cert=read('candidate-certification-integrity.json');filters=read('id-filters.json')
    by={x['ID']:x for x in final['du']};raw={x['ID']:x for x in final['engine_build_cache']}
    initial_raw={x['ID']:x for x in initial['engine_build_cache']}
    assert len(by)==len(final['du'])==344 and set(by)==set(raw),'INVENTORY_DRIFT'
    assert final['maintenance']==[] and final['containers_unchanged'] and final['volumes_unchanged'],'CONCURRENT_CHANGE'
    assert final['protected_images']==initial['protected_images'],'PROTECTED_IMAGE_DRIFT'
    assert len(final['protected_images'])==3,'PROTECTED_IMAGES_MISSING'
    image=next(x for x in final['protected_images'] if x['revision']==CANDIDATE)
    assert image['id']=='sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c'
    assert final['services']==initial['services'],'ACTIVE_SERVICE_DRIFT'
    assert len(final['services'])==4 and all(s['health']=='healthy' and s['guards']=={
        'LIVE_TRADING_ENABLED':'false','MIDAS_D2_DECISION':'A','NIYAMA_LIVE_EXECUTION':'DENIED'} for s in final['services'])
    assert cert['status']=='PASS_EVIDENCE_INTEGRITY' and cert['candidate']==CANDIDATE
    assert cert['evidence_files']==130 and cert['product_files']==39
    assert provenance['source_preservation']=='PASS' and provenance['preserved_source_files']=={'source':3402,'packages':277}
    history=provenance['history'];assert history['Context'].endswith('/'+CANDIDATE) and history['Status']=='completed'
    assert sources['candidate']==CANDIDATE and sources['fallback']==FALLBACK
    files={x['path']:x for x in sources['files']}
    for path in ['src/app/api/stripe/checkout/route.ts','src/lib/trading/strategy-validation.ts']:
        assert not files[path]['identical'] and files[path]['candidate_sha256']!=files[path]['fallback_sha256'],'NO_PROVEN_CACHE_MISS'
    assert sources['changed_inputs_excluded_by_dockerignore'] is False
    assert files['Dockerfile.dockerignore']['identical']
    assert files['package.json']['identical'] and files['package-lock.json']['identical']
    assert filters['status']=='PASS_READ_ONLY_EXACT_ID_FILTERS'
    assert [x['selected_ids'] for x in filters['filters']]==[[x] for x in APPROVAL_IDS]
    assert set(RESERVED_IDS)<=set(by) and not set(APPROVAL_IDS)&set(RESERVED_IDS)
    children={i:[x['ID'] for x in by.values() if i in (x.get('Parents') or [])] for i in by}
    assert children[APPROVAL_IDS[0]]==[] and children[APPROVAL_IDS[1]]==[APPROVAL_IDS[0]],'OTHER_CONSUMER'
    assert by[APPROVAL_IDS[0]]['Parents']==[APPROVAL_IDS[1]]
    assert by[APPROVAL_IDS[1]]['Parents']==['mwuexwmbs1tozayp9eu64qja1']
    vertices={v['kind']:v for v in provenance['vertices']}
    expected_sizes=[391286784,141385728]
    approved=[]
    for id,size,kind in zip(APPROVAL_IDS,expected_sizes,['midas_build','source_copy']):
        record=by[id];api=raw[id];v=vertices[kind]
        assert api==initial_raw[id],'RECORD_CHANGED_SINCE_PROVENANCE'
        assert not record['Shared'] and record['Reclaimable'] and not api['Shared'] and not api['InUse'],'IN_USE_OR_SHARED'
        assert record['Type']==api['Type']=='regular' and record['UsageCount']==api['UsageCount']==1
        assert api['Size']==size and record['description_sha256']==api['description_sha256']
        assert record['Parents']==api[' Parents'],'PARENT_MISMATCH'
        when=datetime.datetime.fromisoformat(api['CreatedAt'].replace('Z','+00:00'))
        start=datetime.datetime.fromisoformat(v['started'].replace('Z','+00:00'))
        end=datetime.datetime.fromisoformat(v['completed'].replace('Z','+00:00'))
        assert start<=when<=end and not v['error_present'],'UNPROVEN_BUILD_ORIGIN'
        if kind=='midas_build':assert record['midas_secret_marker'] is True
        else:assert record['description_sha256']==v['name_sha256']
        approved.append({'id':id,'size_bytes':size,'owner':'MIDAS T1','owner_approval':True,
            'source_release':CANDIDATE,'build_ref':history['Ref'],'kind':kind,'shared':False,'in_use':False,
            'reclaimable':True,'mutable':record['Mutable'],'parents':record['Parents'],
            'last_used_at':api['LastUsedAt'],'created_at':api['CreatedAt'],'usage_count':1,
            'description_sha256':api['description_sha256'],'dependent_cache_ids':children[id],
            'not_needed_by_fallback':True,'runtime_and_rollback_images_preserved':True,
            'source_preservation':'3402 source + 277 package file hashes match the certified manifest',
            'deletion_order':len(approved)+1,'execution_performed':False})
    common=set();todo=['mwuexwmbs1tozayp9eu64qja1']
    while todo:
        i=todo.pop()
        if i in common:continue
        common.add(i);todo.extend(by[i].get('Parents') or [])
    classification=[]
    for id in sorted(by):
        record=by[id]
        if id in APPROVAL_IDS:status='APPROVED_MIDAS_T1_ONLY'
        elif record['Shared']:status='DENIED_SHARED'
        elif id in RESERVED_IDS:status='DENIED_RESERVED_FALLBACK'
        elif id in common:status='DENIED_COMMON_BUILD_ANCESTOR'
        else:status='DENIED_OWNER_OR_DISPOSABILITY_UNPROVEN'
        classification.append({'id':id,'size_bytes':raw[id]['Size'],'status':status,'deletion_approved':id in APPROVAL_IDS})
    total=sum(x['size_bytes'] for x in approved);gap=max(0,final['required_bytes']-final['free_bytes'])
    return {'status':'PASS_OWNER_APPROVAL_NO_DELETION','owner':'MIDAS T1',
        'measured_at':final['time'],'scope':'Two completed-candidate BuildKit records only; no images or source directories',
        'approved':approved,'counts':dict(collections.Counter(x['status'] for x in classification)),
        'classification':classification,'protected_reserved_ids':RESERVED_IDS,
        'protected_common_ancestor_ids':sorted(common),'inventory_records':len(by),
        'capacity':{'free_bytes':final['free_bytes'],'required_free_bytes':final['required_bytes'],
            'current_missing_bytes':gap,'approved_record_bytes':total,'projected_free_bytes':final['free_bytes']+total,
            'projected_margin_bytes':final['free_bytes']+total-final['required_bytes'],
            'projected_remaining_missing_bytes':max(0,gap-total),'actual_reclaimed_bytes':0,
            'status':'PROJECTED_SUFFICIENT_NOT_YET_RECLAIMED','extension_required_if_projection_realized':False},
        'conditions':['FINAL16 must authorize and coordinate execution separately',
            'Recheck all exact IDs, sizes, parents, descriptions, usage timestamps, not-shared/not-in-use and no concurrent build',
            'Delete only the leaf first, then its source-copy parent; preserve every ancestor and every other cache',
            'No broad prune, no filter by age/description, no image/container/volume/source/backup/secret removal',
            'Abort on any drift; fresh df after actual deletion determines capacity PASS',
            'No build or deployment is authorized by this assessment'],
        'writes_on_ovh':0,'deletions':0,'service_changes':0}

if __name__=='__main__':
    base=Path(__file__).resolve().parent
    result=assess_t1_cache_release(base)
    (base/'approval.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({k:result[k] for k in ['status','counts','capacity']}))
