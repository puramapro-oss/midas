#!/usr/bin/env python3
"""Collect only explicit, sanitized technical receipts; never runtime secrets."""
from pathlib import Path
import hashlib
import json
import re
import subprocess

names = ['e2e-runtime.json', 'buildkit-provenance.json', 'image-preparation.json',
         'image-overlay-preparation.json', 'postgrest-provenance.json', 'redis-restore.json',
         'candidate-image-overlay.json', 'candidate-image-overlay-metadata.json',
         'rollback-stage.json', 'candidate-image.json', 'image-rollback-runtime.json',
         'restore-additional-checks.json', 'demo-pool-runtime.json']
base = Path(__file__).resolve().parent
remote = "from pathlib import Path;import json;r=Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027');names=" + repr(names) + ";print(json.dumps({name:(r/name).read_text() for name in names}))"
result = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'purama-ovh', 'python3', '-'], input=remote, text=True, capture_output=True, check=True, timeout=45)
contents = json.loads(result.stdout)
assert set(contents) == set(names)
hashes = {}
for name, content in contents.items():
    json.loads(content)
    assert not re.search(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|-----BEGIN .*PRIVATE KEY-----', content)
    path = base / name
    if path.exists():
        assert path.read_text() == content, 'DO_NOT_OVERWRITE_RECEIPT'
    else:
        path.write_text(content)
    hashes[name] = hashlib.sha256(content.encode()).hexdigest()
print(json.dumps({'status': 'PASS', 'receipts': hashes}))
