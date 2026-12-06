#!/usr/bin/env python3
"""Read-only export of the current rollback image into a verified private OCI layout."""
from pathlib import Path
import datetime
import hashlib
import json
import shutil
import subprocess
import tarfile

R = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
IMAGE = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3'
assert shutil.disk_usage(R).free > 20 * 1024**3
assert subprocess.check_output(['docker', 'image', 'inspect', '--format', '{{.Id}}', IMAGE], text=True).strip() == IMAGE
archive = R / 'rollback-b9.docker.tar'
assert not archive.exists()
subprocess.run(['docker', 'image', 'save', '--output', str(archive), IMAGE], check=True, timeout=300)
layout = R / 'rollback-b9-oci'
(layout / 'blobs/sha256').mkdir(parents=True)
def blob(data, media_type):
    digest = hashlib.sha256(data).hexdigest()
    (layout / 'blobs/sha256' / digest).write_bytes(data)
    return {'mediaType': media_type, 'digest': 'sha256:' + digest, 'size': len(data)}
with tarfile.open(archive) as tar:
    manifest = json.load(tar.extractfile('manifest.json'))
    assert len(manifest) == 1
    saved = manifest[0]
    config_data = tar.extractfile(saved['Config']).read()
    config = blob(config_data, 'application/vnd.oci.image.config.v1+json')
    assert config['digest'] == IMAGE
    layers = []
    for name in saved['Layers']:
        member = tar.getmember(name)
        assert member.isfile()
        temporary = layout / ('layer-' + str(len(layers)) + '.tmp')
        digest = hashlib.sha256()
        with tar.extractfile(member) as source, temporary.open('xb') as destination:
            for data in iter(lambda: source.read(1024 * 1024), b''):
                destination.write(data)
                digest.update(data)
        checksum = digest.hexdigest()
        temporary.rename(layout / 'blobs/sha256' / checksum)
        layers.append({'mediaType': 'application/vnd.oci.image.layer.v1.tar', 'digest': 'sha256:' + checksum, 'size': member.size})
    assert [layer['digest'] for layer in layers] == json.loads(config_data)['rootfs']['diff_ids']
    image = blob(json.dumps({'schemaVersion': 2, 'mediaType': 'application/vnd.oci.image.manifest.v1+json', 'config': config, 'layers': layers}, separators=(',', ':')).encode(), 'application/vnd.oci.image.manifest.v1+json')
    image['annotations'] = {'org.opencontainers.image.ref.name': 'qualified'}
(layout / 'index.json').write_text(json.dumps({'schemaVersion': 2, 'manifests': [image]}) + '\n')
(layout / 'oci-layout').write_text('{"imageLayoutVersion":"1.0.0"}\n')
subprocess.run([str(R / 'umoci-0.6.0'), 'unpack', '--image', str(layout) + ':qualified', str(R / 'rollback-b9-bundle')], check=True, timeout=300)
receipt = {'status': 'PASS', 'checked_at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'source_commit': '6356c2b9478bc730523c72c98f6a9f53a164e825', 'image_config_digest': IMAGE, 'oci_manifest_digest': image['digest'], 'layer_diff_ids_verified': len(layers), 'layout': str(layout), 'bundle': str(R / 'rollback-b9-bundle'), 'docker_operation': 'read-only image save', 'production_mutations': 0}
(R / 'rollback-stage.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
