#!/usr/bin/env python3
"""Qualify the modern Docker OCI export without rewriting its manifest/config."""
from pathlib import Path
import datetime
import gzip
import hashlib
import json
import subprocess
import tarfile

R = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
IMAGE = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3'
layout = R / 'rollback-b9-oci-v2'
layout.mkdir()
with tarfile.open(R / 'rollback-b9.docker.tar') as stream:
    index = json.load(stream.extractfile('index.json'))
    assert len(index['manifests']) == 1 and index['manifests'][0]['digest'] == IMAGE
    for member in stream.getmembers():
        if member.name in ('index.json', 'oci-layout') or member.name.startswith('blobs/'):
            stream.extract(member, layout, filter='data')
for path in (layout / 'blobs/sha256').iterdir():
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for data in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(data)
    assert h.hexdigest() == path.name
manifest = json.loads((layout / 'blobs/sha256' / IMAGE.split(':')[1]).read_text())
config = json.loads((layout / 'blobs/sha256' / manifest['config']['digest'].split(':')[1]).read_text())
diff_ids = []
for layer in manifest['layers']:
    path = layout / 'blobs/sha256' / layer['digest'].split(':')[1]
    assert path.stat().st_size == layer['size']
    h = hashlib.sha256()
    with gzip.open(path, 'rb') as stream:
        for data in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(data)
    diff_ids.append('sha256:' + h.hexdigest())
assert diff_ids == config['rootfs']['diff_ids']
observed = json.loads(subprocess.check_output(['docker', 'image', 'inspect', '--format', '{{json .RootFS.Layers}}', IMAGE], text=True))
assert diff_ids == observed
index['manifests'][0].setdefault('annotations', {})['org.opencontainers.image.ref.name'] = 'qualified'
(layout / 'index.json').write_text(json.dumps(index) + '\n')
subprocess.run([str(R / 'umoci-0.6.0'), 'unpack', '--image', str(layout) + ':qualified', str(R / 'rollback-b9-bundle')], check=True, timeout=300)
receipt = {'status': 'PASS', 'checked_at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'source_commit': '6356c2b9478bc730523c72c98f6a9f53a164e825', 'image_manifest_digest': IMAGE, 'image_config_digest': manifest['config']['digest'], 'layer_diff_ids_verified': len(diff_ids), 'layout': str(layout), 'bundle': str(R / 'rollback-b9-bundle'), 'docker_operation': 'read-only export and inspect', 'production_mutations': 0, 'initial_failure': 'Legacy Docker config-ID assumption rejected; original export is OCI and its manifest digest equals the Docker image ID.'}
(R / 'rollback-stage.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
