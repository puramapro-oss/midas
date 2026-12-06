#!/usr/bin/env python3
"""One-use, daemonless PostgreSQL qualification runtime; no production mounts."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

ROOT = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
BUNDLE = ROOT / 'postgres-bundle-v2'
NAME = 'midas-t01-closure-pg'
STATE = ROOT / 'runc-state'
assert ROOT.resolve() == ROOT and ROOT.is_dir()
assert BUNDLE.is_dir() and (BUNDLE / 'config.json').is_file(), 'OCI unpack required'
assert os.statvfs(ROOT).f_bavail * os.statvfs(ROOT).f_frsize > 20 * 1024**3
config = json.loads((BUNDLE / 'config.json').read_text())
data = ROOT / 'postgres-data'
data.mkdir(mode=0o700)
os.chown(data, 105, 106)
config['root']['readonly'] = True
config['hostname'] = NAME
config['process'].update({
    'terminal': False, 'user': {'uid': 105, 'gid': 106},
    'cwd': '/', 'noNewPrivileges': True,
    'env': ['PATH=/usr/bin:/bin:/usr/lib/postgresql/bin:/nix/var/nix/profiles/default/bin', 'HOME=/tmp', 'LANG=C', 'LC_ALL=C'],
    'args': ['/bin/sh', '-ec', 'initdb -D /qualification/data -U postgres -A trust --no-locale > /qualification/initdb.log 2>&1; exec postgres -D /qualification/data -c listen_addresses=\'\' -c unix_socket_directories=/tmp -c max_connections=50 -c shared_buffers=64MB -c fsync=on -c full_page_writes=on -c synchronous_commit=on'],
    'capabilities': {k: [] for k in ['bounding', 'effective', 'inheritable', 'permitted', 'ambient']},
    'rlimits': [{'type': 'RLIMIT_NOFILE', 'hard': 4096, 'soft': 4096}],
})
config['mounts'] = [m for m in config['mounts'] if m['destination'] != '/sys']
config['mounts'].extend([
    {'destination': '/qualification', 'type': 'bind', 'source': str(data), 'options': ['rbind', 'rw', 'nosuid', 'nodev']},
    {'destination': '/tmp', 'type': 'tmpfs', 'source': 'tmpfs', 'options': ['nosuid', 'nodev', 'mode=1777', 'size=268435456']},
])
config['linux']['namespaces'] = [{'type': n} for n in ['pid', 'network', 'ipc', 'uts', 'mount', 'cgroup']]
config['linux']['cgroupsPath'] = '/midas-t01-closure-pg'
config['linux']['resources'].update({'memory': {'limit': 1073741824}, 'cpu': {'period': 100000, 'quota': 100000}, 'pids': {'limit': 128}})
(BUNDLE / 'config.json').write_text(json.dumps(config, indent=2) + '\n')
STATE.mkdir(mode=0o700)
with (ROOT / 'postgres-runtime.log').open('xb') as log:
    result = subprocess.run(['runc', '--root', str(STATE), 'run', '--detach', '--pid-file', str(ROOT / 'postgres.pid'), '--bundle', str(BUNDLE), NAME], stdout=log, stderr=log)
if result.returncode:
    print(json.dumps({'status': 'BLOCKED', 'step': 'runc_start', 'exit': result.returncode, 'log': (ROOT / 'postgres-runtime.log').read_text()[-4000:]}))
    raise SystemExit(result.returncode)
state = json.loads(subprocess.check_output(['runc', '--root', str(STATE), 'state', NAME]))
pid = state['pid']
assert pid > 1
namespaces = {n: {'host': os.readlink('/proc/1/ns/' + n), 'private': os.readlink(f'/proc/{pid}/ns/' + n)} for n in ['pid', 'net', 'ipc', 'mnt', 'uts', 'cgroup']}
assert all(v['host'] != v['private'] for v in namespaces.values())
command = ['runc', '--root', str(STATE), 'exec', '--user', '105:106', NAME, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-h', '/tmp', '-U', 'postgres', '-d', 'postgres', '-At', '-c', 'SELECT version();']
for attempt in range(30):
    probe = subprocess.run(command, capture_output=True, text=True)
    if probe.returncode == 0:
        break
    time.sleep(1)
receipt = {'status': 'PASS' if probe.returncode == 0 else 'BLOCKED', 'candidate': 'f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5', 'pid': pid, 'namespaces': namespaces, 'rootfs_readonly': True, 'host_ports': [], 'production_mounts': [], 'shared_docker_mutated': False, 'data_directory': str(data), 'version': probe.stdout.strip(), 'error': probe.stderr[-2000:], 'config_sha256': hashlib.sha256((BUNDLE / 'config.json').read_bytes()).hexdigest()}
(ROOT / 'postgres-runtime.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt, indent=2))
raise SystemExit(probe.returncode)
