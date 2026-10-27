#!/usr/bin/env python3
"""Check this dossier and preserved foreign WIP; never inspect secret files."""
import ast
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess

base = Path(__file__).resolve().parent
root = base.parent.parent
baseline = json.loads((base / 'foreign-wip-baseline.json').read_text())
for name, expected in baseline.items():
    assert hashlib.sha256((root / name).read_bytes()).hexdigest() == expected, name

counts = {'python': 0, 'javascript': 0, 'json': 0, 'files_scanned': 0}
for file in sorted(base.rglob('*')):
    if not file.is_file() or file.name in {'SHA256SUMS.json', 'final-verification.json'}:
        continue
    assert not file.is_symlink() and not file.name.startswith('.env'), file.name
    source = file.read_text()
    assert not re.search(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|-----BEGIN [A-Z ]*PRIVATE KEY-----', source), file.name
    counts['files_scanned'] += 1
    if file.suffix == '.py':
        ast.parse(source, filename=str(file)); counts['python'] += 1
    elif file.suffix in {'.mjs', '.cjs'}:
        subprocess.run(['node', '--check', str(file)], check=True, capture_output=True)
        counts['javascript'] += 1
    elif file.suffix == '.json':
        json.loads(source); counts['json'] += 1

subprocess.run(['git', 'diff', '--check'], cwd=root, check=True)
receipt = {'status': 'PASS', 'checked_at': datetime.now(timezone.utc).isoformat(),
    'command': 'python3 -B audits/midas-t1-technical-closure-20261027/verify-evidence.py',
    'cwd': str(root), 'checks': counts, 'foreign_wip_hashes_unchanged': len(baseline),
    'scan_scope': 'This dossier only; JWT/private-key signatures, not a full secret audit',
    'product_tests_executed_by_this_verifier': False, 'targeted_gate_receipt': 'login-node24-gates.json'}
(base / 'final-verification.json').write_text(json.dumps(receipt, indent=2) + '\n')
manifest = {str(file.relative_to(base)): hashlib.sha256(file.read_bytes()).hexdigest()
    for file in sorted(base.rglob('*')) if file.is_file() and file.name != 'SHA256SUMS.json'}
(base / 'SHA256SUMS.json').write_text(json.dumps(manifest, indent=2) + '\n')
assert all(hashlib.sha256((base / name).read_bytes()).hexdigest() == digest for name, digest in manifest.items())
print(json.dumps({**receipt, 'manifest_entries': len(manifest)}))
