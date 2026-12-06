#!/usr/bin/env python3
"""Run existing audited demo identity helper in memory; no remote installation.

The helper reads protected credentials internally and emits only fixed,
redacted results. This wrapper never receives credentials or provider bodies.
"""
import hashlib
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
root = base.parents[2]
maintenance = (root / 'deploy/ovh/metaapi-token-maintenance.py').read_text()
preflight = (root / 'deploy/ovh/metaapi-demo-preflight.py').read_text()
bootstrap_start = preflight.index('module_spec =')
bootstrap_end = preflight.index('DEMO_KEYS =')
adapted = preflight[:bootstrap_start] + 'maintenance = __import__("midas_metaapi_maintenance")\n\n' + preflight[bootstrap_end:]
remote = '''import contextlib,datetime,io,json,subprocess,sys,types
maintenance=types.ModuleType('midas_metaapi_maintenance')
maintenance.__file__='/nonexistent/audited/metaapi-token-maintenance.py'
sys.modules[maintenance.__name__]=maintenance
exec(compile(MAINTENANCE,maintenance.__file__,'exec'),maintenance.__dict__)
preflight=types.ModuleType('midas_demo_preflight')
preflight.__file__='/nonexistent/audited/metaapi-demo-preflight.py'
exec(compile(PREFLIGHT,preflight.__file__,'exec'),preflight.__dict__)
output=io.StringIO()
with contextlib.redirect_stdout(output): code=preflight.main()
identity=json.loads(output.getvalue())
sql="BEGIN READ ONLY; SELECT json_build_object('global_halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),'demo_schema_present',to_regclass('midas.demo_execution_accounts') IS NOT NULL,'postgres_version',current_setting('server_version')); COMMIT;"
result=subprocess.run(['docker','exec','-i','purama-midas-supabase-db-production','psql','-X','-U','supabase_admin','-d','postgres','-At','-v','ON_ERROR_STOP=1'],input=sql,text=True,capture_output=True,check=True)
database=json.loads(next(line for line in result.stdout.splitlines() if line.startswith('{')))
rollback='sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f'
image=subprocess.run(['docker','image','inspect',rollback,'--format','{{.Id}}'],text=True,capture_output=True)
print(json.dumps({'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'identity_helper_exit':code,'demo_identity':identity,'database':database,'rollback_image':rollback,'rollback_present':image.returncode==0 and image.stdout.strip()==rollback,'orders_sent':0,'production_writes':0}))
'''.replace('MAINTENANCE', repr(maintenance)).replace('PREFLIGHT', repr(adapted))
result = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o',
    'ConnectTimeout=10', 'purama-ovh', 'python3 -B -'], input=remote, text=True, capture_output=True, timeout=70)
if result.returncode:
    raise SystemExit('READ_ONLY_HELPER_FAILED; private stderr withheld')
receipt = json.loads(result.stdout)
receipt['helper_sha256'] = { 'maintenance': hashlib.sha256(maintenance.encode()).hexdigest(),
    'preflight_original': hashlib.sha256(preflight.encode()).hexdigest() }
with (base / 'demo-readonly.json').open('x') as output:
    json.dump(receipt, output, indent=2); output.write('\n')
print(json.dumps(receipt))
