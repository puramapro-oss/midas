"""Read a completed MIDAS build's provenance and verify preserved sources."""
import datetime, hashlib, json, pathlib, subprocess

REF='5vu7x1npl7vj0xavrp72unrnj'
SHA='ec8f1526d9c0a4673dc6836bd8135b24aa3348c3'
ROOT=pathlib.Path('/opt/purama/apps/midas/releases')/SHA

def run(args):
    result=subprocess.run(args,text=True,capture_output=True,timeout=90)
    assert result.returncode==0,'READ_PROVENANCE_COMMAND_FAILED'
    return result

inspection=json.loads(run(['docker','buildx','history','inspect',REF,'--format','json']).stdout)
metadata={k:inspection[k] for k in ['Name','Ref','Context','Dockerfile','Status','StartedAt','CompletedAt','Duration','NumCompletedSteps','NumTotalSteps','NumCachedSteps']}
assert metadata['Context']==str(ROOT) and metadata['Status']=='completed'
assert metadata['NumCompletedSteps']==metadata['NumTotalSteps']
data=run(['docker','buildx','history','logs',REF,'--progress','rawjson'])
vertices={};schemas=set();ignored_log_entries=0
for line in (data.stdout+'\n'+data.stderr).splitlines():
    try:row=json.loads(line)
    except json.JSONDecodeError:continue
    schemas.update(row.keys())
    # Raw log bytes and arbitrary messages are deliberately never persisted.
    if 'data' in row or 'logs' in row:ignored_log_entries+=1
    name=row.get('name','')
    kind='midas_build' if '/run/secrets/midas_env' in name else 'source_copy' if '[builder 5/6] COPY source/' in name else None
    if kind:
        key=row.get('id') or row.get('digest')
        clean={k:row[k] for k in ['id','digest','inputs','started','completed','cached','timestamp'] if k in row}
        clean['kind']=kind;clean['name_sha256']=hashlib.sha256(name.encode()).hexdigest()
        clean['error_present']=bool(row.get('error'))
        vertices[key]=vertices.get(key,{})|clean
    for v in row.get('vertexes',[]):
        name=v.get('name','');kind='midas_build' if '/run/secrets/midas_env' in name else 'source_copy' if '[builder 5/6] COPY source/' in name else None
        if kind:
            key=v.get('digest');clean={k:v[k] for k in ['digest','inputs','started','completed','cached'] if k in v}
            clean.update({'kind':kind,'name_sha256':hashlib.sha256(name.encode()).hexdigest(),'error_present':bool(v.get('error'))})
            vertices[key]=vertices.get(key,{})|clean
assert MANIFEST['candidate']==SHA
counts={'source':0,'packages':0}
for section in counts:
    for name,digest in MANIFEST[section].items():
        path=ROOT/name
        assert path.is_file() and not path.is_symlink(),'SOURCE_NOT_PRESERVED'
        assert hashlib.sha256(path.read_bytes()).hexdigest()==digest,'SOURCE_HASH_MISMATCH'
        counts[section]+=1
ignored=[]
for name in ['.dockerignore','source/.dockerignore','source/Dockerfile.dockerignore']:
    f=ROOT/name
    ignored.append({'path':name,'exists':f.exists(),'sha256':hashlib.sha256(f.read_bytes()).hexdigest() if f.is_file() else None})
print(json.dumps({'time':datetime.datetime.now(datetime.timezone.utc).isoformat(),'history':metadata,
    'vertices':list(vertices.values()),'raw_log_schema':sorted(schemas),'raw_log_bodies_withheld':True,
    'ignored_log_entries':ignored_log_entries,'preserved_source_files':counts,
    'dockerignore':ignored,'source_preservation':'PASS','writes':0},indent=2))
