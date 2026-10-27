#!/usr/bin/env python3
"""Provision a synthetic demo database in the already isolated PG runtime."""
from pathlib import Path
import datetime
import hashlib
import json
import subprocess

R = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
runc = ['runc', '--root', str(R / 'runc-state')]
psql = runc + ['exec', '--user', '105:106', 'midas-t01-closure-pg', 'psql', '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-h', '/tmp', '-U', 'restore_admin']
migration = R / 'e2e-work/source/supabase/migrations/20261026210000_demo_account_isolation.sql'
assert hashlib.sha256(migration.read_bytes()).hexdigest() == '22c99a6689ec839758aeca93b6036f26fc78fd172d3cf35d61d17455551504a4'
subprocess.run(psql + ['-d', 'postgres'], input="""
CREATE ROLE midas_demo_pool_t01 LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT BYPASSRLS CONNECTION LIMIT 2;
ALTER ROLE midas_demo_pool_t01 SET statement_timeout = '5s';
ALTER ROLE midas_demo_pool_t01 SET lock_timeout = '3s';
CREATE DATABASE midas_demo_qualification TEMPLATE template0;
REVOKE CONNECT, TEMPORARY ON DATABASE midas_demo_qualification FROM PUBLIC;
GRANT CONNECT ON DATABASE midas_demo_qualification TO midas_demo_pool_t01;
""", text=True, check=True, capture_output=True)
bootstrap = """
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE SCHEMA midas;
CREATE TABLE public.system_settings(id integer PRIMARY KEY CHECK(id=1), trading_halted boolean NOT NULL DEFAULT true);
INSERT INTO public.system_settings(id,trading_halted) VALUES (1,true);
REVOKE ALL ON SCHEMA public FROM PUBLIC;
"""
grants = """
GRANT USAGE ON SCHEMA midas, public TO midas_demo_pool_t01;
GRANT SELECT, INSERT, UPDATE ON midas.demo_execution_accounts, midas.demo_execution_intents,
  midas.demo_execution_positions, midas.demo_execution_losses, midas.demo_execution_commands TO midas_demo_pool_t01;
GRANT DELETE ON midas.demo_execution_positions TO midas_demo_pool_t01;
GRANT SELECT, INSERT ON midas.demo_execution_events TO midas_demo_pool_t01;
GRANT USAGE, SELECT ON SEQUENCE midas.demo_execution_events_id_seq TO midas_demo_pool_t01;
GRANT SELECT, UPDATE (id) ON public.system_settings TO midas_demo_pool_t01;
"""
subprocess.run(psql + ['-d', 'midas_demo_qualification'], input=bootstrap + migration.read_text() + grants, text=True, check=True, capture_output=True)
# This role can authenticate only into the synthetic database, even though the
# private cluster also retains the restored backup for independent inspection.
hba = R / 'postgres-data/data/pg_hba.conf'
before = hba.read_text()
assert 'midas_demo_pool_t01' not in before
hba.write_text('local midas_demo_qualification midas_demo_pool_t01 trust\nlocal all midas_demo_pool_t01 reject\n' + before)
subprocess.run(psql + ['-d', 'postgres', '-c', 'SELECT pg_reload_conf();'], check=True, capture_output=True)
pgstate = json.loads(subprocess.check_output(runc + ['state', 'midas-t01-closure-pg']))
bundle = R / 'demo-pool-bundle'
bundle.mkdir()
spec = json.loads((R / 'candidate-f6-bundle/config.json').read_text())
spec['root']['path'] = str(R / 'candidate-f6-bundle/rootfs')
spec['process'].update({'args': ['/usr/local/bin/node', '--experimental-transform-types', '/tools/demo-pool-proof.mjs'], 'cwd': '/work/source'})
spec['linux']['cgroupsPath'] = '/midas-t01-closure-demo-pool'
for source, destination in [(R / 'e2e-work/source', '/work/source'), (R / 'demo-pool-tools', '/tools'), (Path('/proc') / str(pgstate['pid']) / 'root/tmp', '/demo-pg-socket')]:
    spec['mounts'].append({'destination': destination, 'type': 'bind', 'source': str(source), 'options': ['rbind', 'ro', 'nosuid', 'nodev']})
(bundle / 'config.json').write_text(json.dumps(spec, indent=2) + '\n')
result = subprocess.run(runc + ['run', '--bundle', str(bundle), 'midas-t01-closure-demo-pool'], capture_output=True, text=True, timeout=60)
(R / 'demo-pool-runtime.log').write_text(result.stderr)
if result.returncode:
    print(json.dumps({'status': 'BLOCKED', 'exit_code': result.returncode, 'error': result.stderr[-3000:]}))
    raise SystemExit(result.returncode)
receipt = json.loads(result.stdout)
receipt.update(checked_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
               candidate='f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5',
               migration_sha256=hashlib.sha256(migration.read_bytes()).hexdigest(),
               runtime_config_sha256=hashlib.sha256((bundle / 'config.json').read_bytes()).hexdigest(),
               production_mutations=0, restored_database_modified=False)
(R / 'demo-pool-runtime.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
