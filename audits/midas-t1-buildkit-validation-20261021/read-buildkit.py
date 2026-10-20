"""Read-only Docker metadata. Descriptions are fingerprinted, not disclosed."""
import datetime, hashlib, http.client, json, os, pathlib, re, shutil, socket, subprocess

class UnixDockerReader(http.client.HTTPConnection):
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        self.sock.settimeout(90)
        self.sock.connect('/var/run/docker.sock')

def api(path):
    connection=UnixDockerReader('localhost',timeout=90)
    connection.request('GET',path)
    response=connection.getresponse()
    assert response.status==200, 'DOCKER_METADATA_HTTP_'+str(response.status)
    data=json.loads(response.read())
    connection.close()
    return data

def command(args):
    p=subprocess.run(args,text=True,capture_output=True,timeout=90)
    return p

def containers():
    values=api('/containers/json?all=1')
    return sorted([{'id':v['Id'],'names':v['Names'],'image_id':v['ImageID'],
        'image':v['Image'],'state':v['State']} for v in values],key=lambda x:x['id'])

before=containers()
volumes_before=sorted(v['Name'] for v in api('/volumes')['Volumes'])
version=api('/version')
disk=api('/system/df')
du=command(['docker','buildx','du','--format','{{json .}}'])
assert du.returncode==0,'DU_FAILED'
rows=[]
for line in du.stdout.splitlines():
    raw=json.loads(line);desc=raw.pop('Description','')
    raw['description_sha256']=hashlib.sha256(desc.encode()).hexdigest()
    raw['midas_secret_marker']='/run/secrets/midas_env' in desc
    raw['instruction_category']=next((name for marker,name in [
        ('/run/secrets/midas_env','midas_build'),('[builder 5/6] COPY source/','source_copy'),
        ('[builder 4/6] COPY --from=dependencies','packages_copy'),
        ('node_modules','node_modules'),('local source','source_context'),
        ('pulled from','base_image'),('/root/.npm','npm_cache'),
        ('COPY --from=builder','runtime_copy')] if marker in desc),'other')
    rows.append(raw)
exact=[]
for raw in disk.get('BuildCache',[]):
    entry={k:v for k,v in raw.items() if k!='Description'}
    entry['description_sha256']=hashlib.sha256(raw.get('Description','').encode()).hexdigest()
    exact.append(entry)
protected=[]
for image in ['sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f',
    'sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2',
    'sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c']:
    data=api('/images/'+image+'/json')
    protected.append({'id':data['Id'],'tags':data['RepoTags'],'created':data['Created'],
        'size':data['Size'],'layers':data['RootFS']['Layers'],
        'revision':(data['Config'].get('Labels') or {}).get('org.opencontainers.image.revision')})
services=[]
for name in ['purama-midas','purama-midas-watchdog','purama-midas-live-worker','purama-midas-analysis-worker']:
    d=api('/containers/'+name+'/json');env=dict(v.split('=',1) for v in d['Config']['Env'] if '=' in v)
    services.append({'name':name,'id':d['Id'],'image':d['Image'],'health':d['State'].get('Health',{}).get('Status'),
        'restarts':d['RestartCount'],'started':d['State']['StartedAt'],
        'guards':{k:env.get(k) for k in ['LIVE_TRADING_ENABLED','MIDAS_D2_DECISION','NIYAMA_LIVE_EXECUTION']}})
maintenance=[]
for item in pathlib.Path('/proc').iterdir():
    if not item.name.isdigit():continue
    try:
        args=(item/'cmdline').read_bytes().split(b'\0');name=pathlib.Path(args[0].decode()).name
        text=b' '.join(args).decode(errors='replace')
        if name in ['apt','apt-get','dpkg','buildctl'] or name in ['docker','docker-buildx'] and re.search(r'\b(build|bake|prune|compose)\b',text):
            maintenance.append({'pid':int(item.name),'name':name})
    except (OSError,IndexError): pass
history=command(['docker','buildx','history','ls','--format','json','--no-trunc'])
history_metadata={'supported':history.returncode==0,'exit_code':history.returncode}
if history.returncode==0:
    try:
        entries=[json.loads(x) for x in history.stdout.splitlines() if x.strip()]
        history_metadata['rows']=[{k:v for k,v in row.items() if k.lower() in ['ref','id','name','status','createdat','startedat','completedat','duration','builder','node']} for row in entries]
    except (json.JSONDecodeError,AttributeError):history_metadata['parse_status']='UNSUPPORTED_FORMAT'
else:
    history_metadata['reason']='HISTORY_COMMAND_NOT_AVAILABLE' if 'unknown command' in history.stderr else 'HISTORY_FAILED_DETAILS_WITHHELD'
after=containers();volumes_after=sorted(v['Name'] for v in api('/volumes')['Volumes'])
free=shutil.disk_usage('/opt/purama/apps/midas').free
print(json.dumps({'time':datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'docker_version':version['Version'],'docker_api':version['ApiVersion'],
    'buildx_version':command(['docker','buildx','version']).stdout.strip(),
    'free_bytes':free,'required_bytes':10970698665,'deficit_bytes':max(0,10970698665-free),
    'du':rows,'engine_build_cache':exact,'engine_record_schema':sorted(disk.get('BuildCache',[{}])[0]),
    'protected_images':protected,'services':services,'containers_unchanged':before==after,
    'volumes_unchanged':volumes_before==volumes_after,'maintenance':maintenance,
    'build_history':history_metadata,'writes':0,'deletions':0},indent=2))
