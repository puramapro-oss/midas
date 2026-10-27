#!/usr/bin/env python3
"""Expose only our private PG Unix socket through its existing private bind."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import subprocess
import time

R = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
runc = ['runc', '--root', str(R / 'runc-state')]
name = 'midas-t01-closure-pg'
pgbundle = R / 'postgres-bundle-v2'
socket = R / 'postgres-data/socket'
socket.mkdir(mode=0o755)
os.chown(socket, 105, 106)
config_path = pgbundle / 'config.json'
before = config_path.read_bytes()
(R / 'postgres-config-before-pool.json').write_bytes(before)
config = json.loads(before)
index = config['process']['args'].index('unix_socket_directories=/tmp')
config['process']['args'][index] = 'unix_socket_directories=/tmp,/qualification/socket'
subprocess.run(runc + ['kill', name, 'TERM'], check=True)
for _ in range(120):
    if json.loads(subprocess.check_output(runc + ['state', name]))['status'] == 'stopped':
        break
    time.sleep(0.25)
assert json.loads(subprocess.check_output(runc + ['state', name]))['status'] == 'stopped'
subprocess.run(runc + ['delete', name], check=True)
config_path.write_text(json.dumps(config, indent=2) + '\n')
with (R / 'postgres-private-socket.log').open('xb') as log:
    subprocess.run(runc + ['run', '--detach', '--bundle', str(pgbundle), name], stdout=log, stderr=log, check=True)
psql = runc + ['exec', '--user', '105:106', name, 'psql', '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-h', '/tmp', '-U', 'restore_admin', '-d', 'postgres']
for _ in range(60):
    probe = subprocess.run(psql + ['-c', 'SELECT 1'], capture_output=True, text=True)
    if probe.returncode == 0:
        break
    time.sleep(0.25)
assert probe.returncode == 0 and socket.joinpath('.s.PGSQL.5432').is_socket()
pool_bundle = R / 'demo-pool-bundle'
spec = json.loads((pool_bundle / 'config.json').read_text())
for mount in spec['mounts']:
    if mount['destination'] == '/demo-pg-socket':
        mount['source'] = str(socket)
(pool_bundle / 'config.json').write_text(json.dumps(spec, indent=2) + '\n')
result = subprocess.run(runc + ['run', '--bundle', str(pool_bundle), 'midas-t01-closure-demo-pool'], capture_output=True, text=True, timeout=60)
(R / 'demo-pool-runtime-v2.log').write_text(result.stderr)
if result.returncode:
    print(json.dumps({'status': 'BLOCKED', 'exit_code': result.returncode, 'error': result.stderr[-3000:]}))
    raise SystemExit(result.returncode)
receipt = json.loads(result.stdout)
receipt.update(checked_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
               candidate='f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5',
               migration_sha256='22c99a6689ec839758aeca93b6036f26fc78fd172d3cf35d61d17455551504a4',
               runtime_config_sha256=hashlib.sha256((pool_bundle / 'config.json').read_bytes()).hexdigest(),
               postgres_config_sha256=hashlib.sha256(config_path.read_bytes()).hexdigest(),
               production_mutations=0, restored_database_modified=False,
               initial_failure='proc-root cross-namespace mount rejected; use a named Unix socket under the existing private data bind.')
(R / 'demo-pool-runtime.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
