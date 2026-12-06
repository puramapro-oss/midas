#!/usr/bin/env python3
"""Bounded demo-only quote/margin diagnostic, no trade endpoint or retry.

Existing audited helpers consume protected credentials internally on OVH.
Only a fixed sanitized receipt can leave that process. No files installed.
"""
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
root = base.parents[2]
maintenance = (root / 'deploy/ovh/metaapi-token-maintenance.py').read_text()
preflight = (root / 'deploy/ovh/metaapi-demo-preflight.py').read_text()
start = preflight.index('module_spec =')
end = preflight.index('DEMO_KEYS =')
adapted = preflight[:start] + 'maintenance = __import__("midas_metaapi_maintenance")\n\n' + preflight[end:]
remote = '''import datetime,json,re,resource,sys,time,types
resource.setrlimit(resource.RLIMIT_CORE,(0,0))
m=types.ModuleType('midas_metaapi_maintenance')
m.__file__='/nonexistent/audited/metaapi-token-maintenance.py'
sys.modules[m.__name__]=m
exec(compile(MAINTENANCE,m.__file__,'exec'),m.__dict__)
p=types.ModuleType('midas_demo_preflight')
p.__file__='/nonexistent/audited/metaapi-demo-preflight.py'
exec(compile(PREFLIGHT,p.__file__,'exec'),p.__dict__)
receipt={'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),
 'scope':'MT5_DEMO_EURUSD_READ_ONLY','provider_attempts':0,'trade_endpoint_calls':0,
 'real_account_requests':0,'writes':0,'retries':0,'broker_execution_verified':False,
 'demo_execution_authorized':False,'limits_scope':'existing conservative diagnostic limits, not demo authorization'}
try:
 production=m.parse_vault(m.private_read(m.ROOT/'runtime/.env'))
 risk=m.protected_runtime(production)
 demo=p.parse_demo(m.private_read(m.ROOT/'runtime/metaapi-demo.env'))
 m.require(demo['METAAPI_DEMO_ACCOUNT_ID']!=production['METAAPI_ACCOUNT_ID'] and
   demo['METAAPI_DEMO_TOKEN']!=production['METAAPI_TOKEN'],'DEMO_MUST_DIFFER')
 m.token_claims(demo['METAAPI_DEMO_TOKEN'],demo['METAAPI_DEMO_ACCOUNT_ID'],time.time())
 env={**production,'METAAPI_ACCOUNT_ID':demo['METAAPI_DEMO_ACCOUNT_ID'],
   'METAAPI_REGION':demo['METAAPI_DEMO_REGION']}
 def call(path,body=None):
  receipt['provider_attempts']+=1
  m.require(receipt['provider_attempts']<=4,'REQUEST_BUDGET_EXCEEDED')
  return m.provider_call(env,demo['METAAPI_DEMO_TOKEN'],path,body)
 account=call('/account-information')
 m.require(isinstance(account,dict) and account.get('type')=='ACCOUNT_TRADE_MODE_DEMO'
   and account.get('platform')==demo['METAAPI_DEMO_PLATFORM']=='mt5'
   and str(account.get('login'))==demo['METAAPI_DEMO_LOGIN']
   and account.get('server')==demo['METAAPI_DEMO_SERVER']
   and 'vantage' in str(account.get('broker','')).lower()
   and account.get('tradeAllowed') is True and account.get('investorMode') is False,
   'DEMO_IDENTITY_OR_PERMISSION')
 spec=call('/symbols/EURUSD/specification')
 quote=call('/symbols/EURUSD/current-price')
 m.require(isinstance(spec,dict) and isinstance(quote,dict),'MARKET_RESPONSE')
 review=m.quote_review('EURUSD',spec,quote,env,risk,datetime.datetime.now(datetime.timezone.utc))
 receipt['market']=review
 if not review['fresh']:
  receipt.update(status='BLOCKED_STALE_OR_INVALID_QUOTE',margin='NOT_TESTED',
    reason='staleness is demonstrated; market closure/subscription cause not inferred')
 else:
  margin=call('/calculate-margin',{'symbol':'EURUSD','type':'ORDER_TYPE_BUY',
    'volume':spec['minVolume'],'openPrice':quote['ask']})
  m.require(isinstance(margin,dict) and m.finite(margin.get('margin'),False),'MARGIN_RESPONSE')
  receipt.update(status='PASS_READ_ONLY_MARKET_AND_MARGIN',margin='PASS_DIAGNOSTIC_ONLY',
    free_margin_sufficient=m.finite(account.get('freeMargin'),False) and account['freeMargin']>margin['margin'])
except Exception as error:
 reason=str(error) if isinstance(error,ValueError) and re.fullmatch(r'[A-Z][A-Z0-9_]{1,96}',str(error)) else 'READ_ONLY_DIAGNOSTIC_FAILED'
 receipt.update(status='BLOCKED',reason=reason)
print(json.dumps(receipt))
'''.replace('MAINTENANCE', repr(maintenance)).replace('PREFLIGHT', repr(adapted))
result = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ConnectTimeout=10', 'purama-ovh', 'python3 -B -'], input=remote,
    text=True, capture_output=True, timeout=90)
if result.returncode:
    raise SystemExit('READ_ONLY_HELPER_FAILED; private stderr withheld')
receipt = json.loads(result.stdout)
with (base / 'demo-market-readonly.json').open('x') as output:
    json.dump(receipt, output, indent=2)
    output.write('\n')
print(json.dumps(receipt))
