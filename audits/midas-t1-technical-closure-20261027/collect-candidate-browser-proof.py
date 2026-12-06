#!/usr/bin/env python3
"""Collect an already-sanitized report with its exact log, without runtime files."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

base = Path(__file__).resolve().parent
assert len(sys.argv) == 4, 'LABEL REPORT_DIRECTORY LOG_NAME required'
label, directory, log = sys.argv[1:]
assert re.fullmatch(r'[a-z0-9-]+', label)
assert re.fullmatch(r'midas-auth-local-[A-Za-z0-9]+', directory)
assert re.fullmatch(r'e2e-[a-z0-9-]+\.log', log)
remote = '''from pathlib import Path
import json
r=Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
'''
remote += 'print(json.dumps({"report":(r/"e2e-work/tmp"/' + repr(directory) + '/"report.json").read_text(),"log":(r/' + repr(log) + ').read_text()}))\n'
response = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'purama-ovh', 'python3', '-'], input=remote, text=True, capture_output=True, timeout=45, check=True)
contents = json.loads(response.stdout)
report = json.loads(contents['report'])
assert report['sha'] == '760adaf0c8192256fbff002344f119253efcc7ef' and report['dirty'] is False
for path in ['src/app/login/page.tsx','src/app/login/page.test.tsx']:
    assert report['inputs'][path] == hashlib.sha256((base.parent.parent/path).read_bytes()).hexdigest()
hashes = {}
for kind, content in contents.items():
    assert not re.search(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|-----BEGIN .*PRIVATE KEY-----', content)
    name = label + ('.json' if kind == 'report' else '.log')
    target = base / name
    with target.open('x') as stream:
        stream.write(content)
    hashes[name] = hashlib.sha256(content.encode()).hexdigest()
print(json.dumps({'passed': report['passed'], 'build_id': report.get('buildId'),
    'projects': [{'name': row['name'], 'passed': row.get('passed', False),
        'critical_checks': len(row.get('critical', {}).get('checks', [])),
        'paper_cases': len(row.get('paperFaults', {}).get('cases', [])),
        'paper_remaining': len(row.get('paperFaults', {}).get('notTested', []))} for row in report['projects']], 'hashes': hashes}))
