#!/usr/bin/env python3
"""Read-only drift check. Never serialize a container environment or credential."""
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess

R = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
names = ['purama-midas', 'purama-midas-watchdog', 'purama-midas-live-worker', 'purama-midas-analysis-worker']
expected = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3'
guards = {'LIVE_TRADING_ENABLED': 'false', 'MIDAS_D2_DECISION': 'A', 'NIYAMA_LIVE_EXECUTION': 'DENIED'}
def run(args, data=None):
    result = subprocess.run(args, input=data, capture_output=True, timeout=30)
    assert result.returncode == 0, 'READ_ONLY_COMMAND_FAILED'
    return result.stdout

services = []
for row in json.loads(run(['docker', 'inspect', *names])):
    environment = dict(item.split('=', 1) for item in row['Config']['Env'] if '=' in item)
    observed = {key: environment.get(key) for key in guards}
    services.append({'name': row['Name'].lstrip('/'), 'image': row['Image'],
        'health': row['State']['Health']['Status'], 'restarts': row['RestartCount'], 'guards': observed})
    assert row['Image'] == expected and row['State']['Health']['Status'] == 'healthy'
    assert row['RestartCount'] == 0 and observed == guards
sql = "SELECT json_build_object('halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),'risk',(SELECT md5(string_agg(row_to_json(t)::text,E'\\n' ORDER BY user_id,provider)) FROM midas.user_risk_settings t));"
state = json.loads(run(['docker', 'exec', '-i', 'purama-midas-supabase-db-production', 'psql', '-X', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], sql.encode()))
assert state == {'halt': True, 'risk': 'be527422faa473d33777e905426641f4'}
public = {}
for route in ['/api/status', '/login']:
    code = run(['curl', '--silent', '--show-error', '--max-time', '20', '--output', '/dev/null', '--write-out', '%{http_code}', 'https://midas.purama.dev' + route]).decode()
    assert code == '200', 'PUBLIC_HTTP_NOT_200'
    public[route] = int(code)
receipt = {'status': 'PASS', 'checked_at': datetime.now(timezone.utc).isoformat(),
    'services': services, 'financial_state': state, 'public_https': public,
    'writes': 0, 'orders': 0, 'production_changed': False}
with (R / 'final-production-readonly.json').open('x') as stream:
    json.dump(receipt, stream, indent=2); stream.write('\n')
print(json.dumps(receipt))
