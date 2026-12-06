#!/usr/bin/env python3
"""Stop only the completed T01 qualification runtimes; preserve every artifact."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import signal
import subprocess
import time

R = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
state = R / 'runc-state'
expected = {
    'midas-t01-closure-e2e': 'browser-bundle',
    'midas-t01-closure-pg': 'postgres-bundle-v2',
    'midas-t01-closure-redis': 'redis-production-bundle',
}

def run(*args):
    return subprocess.check_output(args, text=True, timeout=20)

def alive(pid):
    path = Path('/proc') / str(pid)
    return path.exists() and (path / 'stat').read_text().split(')')[1].split()[0] != 'Z'

def wait_stopped(pid):
    for _ in range(150):
        if not alive(pid):
            return
        time.sleep(.1)
    raise RuntimeError('OWN_PROCESS_DID_NOT_STOP_' + str(pid))

report = R / 'e2e-work/tmp/midas-auth-local-yqrxbM/report.json'
proof = json.loads(report.read_text())
assert proof['sha'] == '760adaf0c8192256fbff002344f119253efcc7ef'
assert proof['dirty'] is False and 'passed' in proof
rows = json.loads(run('runc', '--root', str(state), 'list', '--format', 'json'))
assert {row['id'] for row in rows} == set(expected)
for row in rows:
    assert row['bundle'] == str(R / expected[row['id']])
    assert row['status'] in {'running', 'stopped'}
    if row['status'] == 'running':
        assert Path(f"/proc/{row['pid']}/cgroup").read_text().strip() == '0::/' + row['id']
    else:
        assert row['pid'] == 0

# A completed test report alone is insufficient: no browser/test/backend may
# still be working in the namespace when its runtime is stopped.
group = Path('/sys/fs/cgroup/midas-t01-closure-e2e')
for raw in ((group / 'cgroup.procs').read_text().split() if group.exists() else []):
    cmd = Path('/proc') / raw / 'cmdline'
    if cmd.exists():
        data = cmd.read_bytes()
        assert b'/bin/sleep\x00infinity' in data or b'/work/tools/font-proxy.py\x00--bridge' in data, 'E2E_WORK_STILL_ACTIVE'

stopped = []
for row in rows:
    if row['status'] == 'stopped':
        stopped.append({'id': row['id'], 'pid': 0, 'signal': 'ALREADY_STOPPED'})
        continue
    # PID 1 sleep ignores TERM. Its cgroup was checked above to contain only
    # the idle holder and font relay; no browser, database or test is killed.
    stop_signal = {'midas-t01-closure-pg': 'INT',
        'midas-t01-closure-redis': 'TERM', 'midas-t01-closure-e2e': 'KILL'}[row['id']]
    run('runc', '--root', str(state), 'kill', row['id'], stop_signal)
    wait_stopped(row['pid'])
    stopped.append({'id': row['id'], 'pid': row['pid'], 'signal': stop_signal})

builder = json.loads((R / 'image-overlay-preparation.json').read_text())
pid = builder['pid']
assert Path(f'/proc/{pid}/exe').resolve() == R / 'buildkit-tools/bin/buildkitd'
assert str(R / 'buildkit-overlay.toml').encode() in Path(f'/proc/{pid}/cmdline').read_bytes()
assert Path(f'/proc/{pid}/cgroup').read_text().strip() == '0::/midas-t01-closure-buildkit'
os.kill(pid, signal.SIGTERM)
wait_stopped(pid)
stopped.append({'id': 'private-overlay-buildkit', 'pid': pid, 'signal': 'TERM'})

fonts = json.loads((R / 'font-processes.json').read_text())
pid = fonts['host']
if alive(pid):
    assert str(R / 'e2e-work/tools/font-proxy.py').encode() in Path(f'/proc/{pid}/cmdline').read_bytes()
    os.kill(pid, signal.SIGTERM)
    wait_stopped(pid)
stopped.append({'id': 'font-host-relay', 'pid': pid, 'signal': 'TERM'})
wait_stopped(fonts['bridge'])

remaining = {}
for name in [*expected, 'midas-t01-closure-buildkit']:
    p = Path('/sys/fs/cgroup') / name / 'cgroup.procs'
    remaining[name] = p.read_text().split() if p.exists() else []
    assert not remaining[name], 'OWN_CGROUP_STILL_ACTIVE'
final = json.loads(run('runc', '--root', str(state), 'list', '--format', 'json'))
assert all(row['status'] == 'stopped' and row['pid'] == 0 for row in final)
receipt = {'status': 'PASS', 'checked_at': datetime.now(timezone.utc).isoformat(),
    'candidate': proof['sha'], 'strict_e2e_passed': proof['passed'],
    'qualification_completed_with_blockers': True, 'stopped': stopped, 'remaining_cgroup_processes': remaining,
    'runc_states': [{'id': row['id'], 'status': row['status'], 'pid': row['pid']} for row in final],
    'volumes_and_evidence_preserved': True, 'foreign_processes_stopped': 0,
    'production_mutations': 0, 'runc_states_deleted': False}
with (R / 'runtime-closure.json').open('x') as stream:
    json.dump(receipt, stream, indent=2); stream.write('\n')
print(json.dumps(receipt))
