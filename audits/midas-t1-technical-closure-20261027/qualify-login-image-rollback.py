#!/usr/bin/env python3
"""Boot the exact candidate, then its rollback, without production networking."""
from pathlib import Path
import datetime
import gzip
import hashlib
import json
import os
import subprocess
import tarfile
import time

R = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
SHA = '760adaf0c8192256fbff002344f119253efcc7ef'
MANIFEST = 'sha256:577707603f0d439856251a6a317b51a2b48d3137f89b1d28f4e2d29f7cbfc69c'
ROLLBACK = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3'
layout = R / 'candidate-760adaf-oci'
layout.mkdir()
with tarfile.open(R / 'candidate-760adaf.oci.tar') as stream:
    index = json.load(stream.extractfile('index.json'))
    assert len(index['manifests']) == 1 and index['manifests'][0]['digest'] == MANIFEST
    for member in stream.getmembers():
        if member.name in ('index.json', 'oci-layout') or member.name.startswith('blobs/'):
            stream.extract(member, layout, filter='data')
for path in (layout / 'blobs/sha256').iterdir():
    assert hashlib.file_digest(path.open('rb'), 'sha256').hexdigest() == path.name
manifest = json.loads((layout / 'blobs/sha256' / MANIFEST.split(':')[1]).read_text())
config = json.loads((layout / 'blobs/sha256' / manifest['config']['digest'].split(':')[1]).read_text())
diff_ids = []
for layer in manifest['layers']:
    path = layout / 'blobs/sha256' / layer['digest'].split(':')[1]
    assert path.stat().st_size == layer['size']
    with gzip.open(path, 'rb') as stream:
        diff_ids.append('sha256:' + hashlib.file_digest(stream, 'sha256').hexdigest())
assert diff_ids == config['rootfs']['diff_ids']
subprocess.run([str(R / 'umoci-0.6.0'), 'unpack', '--image', str(layout) + ':' + SHA, str(R / 'candidate-760adaf-bundle')], check=True, timeout=300)
runc = ['runc', '--root', str(R / 'runc-state')]
name = 'midas-t01-closure-image-proof'
results = []
for label, image, source in [('candidate', MANIFEST, SHA), ('rollback', ROLLBACK, '6356c2b9478bc730523c72c98f6a9f53a164e825')]:
    bundle = R / ('candidate-760adaf-bundle' if label == 'candidate' else 'rollback-b9-bundle')
    spec = json.loads((bundle / 'config.json').read_text())
    spec['root']['readonly'] = True
    spec['hostname'] = name
    spec['process'].update({
        'terminal': False, 'user': {'uid': 1001, 'gid': 1001}, 'cwd': '/app/source',
        'noNewPrivileges': True, 'args': ['/usr/local/bin/node', '/app/source/server.js'],
        'env': ['PATH=/usr/local/bin:/usr/bin:/bin', 'HOME=/tmp', 'NODE_ENV=production',
                'HOSTNAME=0.0.0.0', 'PORT=3000', 'NEXT_TELEMETRY_DISABLED=1',
                'LIVE_TRADING_ENABLED=false', 'MIDAS_D2_DECISION=A', 'NIYAMA_LIVE_EXECUTION=DENIED'],
        'capabilities': {k: [] for k in ['bounding', 'effective', 'inheritable', 'permitted', 'ambient']},
        'rlimits': [{'type': 'RLIMIT_NOFILE', 'hard': 4096, 'soft': 4096}],
    })
    spec['mounts'] = [m for m in spec['mounts'] if m['destination'] not in ('/sys', '/tmp')]
    spec['mounts'].append({'destination': '/tmp', 'type': 'tmpfs', 'source': 'tmpfs', 'options': ['nosuid', 'nodev', 'mode=1777', 'size=134217728']})
    spec['linux']['namespaces'] = [{'type': n} for n in ['pid', 'network', 'ipc', 'uts', 'mount', 'cgroup']]
    spec['linux']['cgroupsPath'] = '/' + name
    spec['linux']['resources'].update({'memory': {'limit': 1073741824}, 'cpu': {'period': 100000, 'quota': 100000}, 'pids': {'limit': 128}})
    (bundle / 'config.json').write_text(json.dumps(spec, indent=2) + '\n')
    with (R / (label + '-760adaf-image-smoke.log')).open('xb') as log:
        subprocess.run(runc + ['run', '--detach', '--bundle', str(bundle), name], stdout=log, stderr=log, check=True)
    try:
        state = json.loads(subprocess.check_output(runc + ['state', name]))
        pid = state['pid']
        namespaces = {n: {'host': os.readlink('/proc/1/ns/' + n), 'private': os.readlink(f'/proc/{pid}/ns/' + n)} for n in ['pid', 'net', 'ipc', 'mnt', 'uts', 'cgroup']}
        assert all(v['host'] != v['private'] for v in namespaces.values())
        subprocess.run(['nsenter', '-t', str(pid), '-n', 'ip', 'link', 'set', 'lo', 'up'], check=True)
        probe = """(async()=>{
          let ready=false;for(let n=0;n<30;n++){try{await fetch('http://127.0.0.1:3000/login',{signal:AbortSignal.timeout(1000)});ready=true;break}catch{await new Promise(r=>setTimeout(r,500))}}
          if(!ready)throw Error('SERVER_NOT_READY');const rows=[];
          for(const path of ['/api/status','/login','/dashboard']){const r=await fetch('http://127.0.0.1:3000'+path,{redirect:'manual',signal:AbortSignal.timeout(10000)});const row={path,status:r.status};if(path==='/api/status'){const b=await r.json();Object.assign(row,{app:b.app,serviceStatus:b.status,services:b.services})}else if(r.headers.get('location'))row.location=new URL(r.headers.get('location'),'http://127.0.0.1:3000').pathname;rows.push(row)}
          console.log(JSON.stringify(rows));
        })().catch(e=>{console.error(e.name+': '+e.message);process.exit(1)})"""
        observed = json.loads(subprocess.check_output(runc + ['exec', '--user', '1001:1001', name, '/usr/local/bin/node', '-e', probe], timeout=45, text=True))
        assert observed[0]['status'] == 200 and observed[0]['app'] == 'midas'
        assert observed[1]['status'] == 200
        assert observed[2]['status'] in (302, 307) and observed[2]['location'] == '/login'
        results.append({'status': 'PASS', 'stage': label, 'source_commit': source, 'manifest_digest': image,
                        'checks': observed, 'namespaces': namespaces, 'runtime_config_sha256': hashlib.sha256((bundle / 'config.json').read_bytes()).hexdigest(),
                        'build_id': (bundle / 'rootfs/app/source/.next/BUILD_ID').read_text().strip()})
    finally:
        subprocess.run(runc + ['kill', name, 'TERM'], check=True)
        for _ in range(30):
            if json.loads(subprocess.check_output(runc + ['state', name]))['status'] == 'stopped':
                break
            time.sleep(0.25)
        assert json.loads(subprocess.check_output(runc + ['state', name]))['status'] == 'stopped'
        subprocess.run(runc + ['delete', name], check=True)
receipt = {'status': 'PASS', 'checked_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
           'candidate': SHA, 'candidate_manifest': MANIFEST, 'candidate_config': manifest['config']['digest'],
           'candidate_layer_diff_ids_verified': len(diff_ids), 'sequence': results,
           'scope': 'Sequential immutable candidate and rollback boot/HTTP proof in private namespaces; no production cutover or database overwrite.',
           'external_market_status': 'degraded expected: private network has loopback only',
           'production_mutations': 0, 'host_ports': [], 'broker_credentials': False, 'live_execution': False}
(R / 'image-rollback-760adaf.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
