#!/usr/bin/env python3
"""One bounded demo-only catalogue sample; no orders or persistent subscription.

Reuses the prior qualification without rerunning its four rejected instruments.
Quotes use MetaApi's default temporary subscription behaviour (no keepSubscription).
No provider response, credential or account identifier is printed verbatim.
"""
import datetime
import json
from pathlib import Path
import re
import subprocess
import sys

PREVIOUS = frozenset(('EURUSD', 'LTCUSD', 'ADAUSD', 'XLMUSD', 'BCHUSD'))
PRIORITY = ('DOGEUSD', 'TRXUSD', 'ALGOUSD', 'EOSUSD', 'XTZUSD', 'IOTAUSD', 'NEOUSD', 'DOTUSD', 'LINKUSD', 'SOLUSD')


def catalog_search(call, review, identity_ok, now, search_source):
    attempts = 0
    catalog_diagnostic = None
    def bounded(path, body=None):
        nonlocal attempts
        if attempts >= 16:
            raise ValueError('REQUEST_BUDGET_EXCEEDED')
        attempts += 1
        return call(path, body)
    try:
        account = bounded('/account-information')
        if not identity_ok(account):
            raise ValueError('DEMO_IDENTITY_OR_PERMISSION')
        cache = {'/account-information': account}
        for path in ('/positions', '/orders'):
            value = bounded(path)
            if not isinstance(value, list) or value:
                raise ValueError('DEMO_MUST_BE_EMPTY')
            cache[path] = value
        symbols = bounded('/symbols')
        catalog_diagnostic = {'type': type(symbols).__name__,
                              'count': len(symbols) if isinstance(symbols, list) else None,
                              'invalid_literal_count': sum(not isinstance(s, str) or not re.fullmatch(
                                  r'(?=.*[A-Za-z0-9])[A-Za-z0-9#.&+_:\-]{1,32}', s)
                                  for s in symbols) if isinstance(symbols, list) and len(symbols) <= 10000 else None}
        if (not isinstance(symbols, list) or len(symbols) > 10000 or not symbols or
                not all(isinstance(s, str) and re.fullmatch(r'(?=.*[A-Za-z0-9])[A-Za-z0-9#.&+_:\-]{1,32}', s) for s in symbols)):
            raise ValueError('CATALOG_INVALID')
        # Select only broker-returned literal symbols. Name is a search heuristic,
        # never evidence of contract size, currency, permission or tradability.
        candidates = [s for s in set(symbols) if s.endswith('USD') and s not in PREVIOUS]
        candidates.sort(key=lambda s: (PRIORITY.index(s) if s in PRIORITY else len(PRIORITY), s))
        candidates = candidates[:4]
        if not candidates:
            raise ValueError('NO_NEW_CATALOG_CANDIDATE')
        namespace = {}
        exec(compile(search_source, '/audited/previous-search.py', 'exec'), namespace)
        namespace['SYMBOLS'] = tuple(candidates)
        def reviewed(symbol, spec, quote, time):
            row = review(symbol, spec, quote, time)
            linear = spec.get('priceCalculationMode') in (
                'SYMBOL_CALC_MODE_FOREX', 'SYMBOL_CALC_MODE_FOREX_NO_LEVERAGE', 'SYMBOL_CALC_MODE_CFD',
                'SYMBOL_CALC_MODE_CFDINDEX', 'SYMBOL_CALC_MODE_CFDLEVERAGE', 'SYMBOL_CALC_MODE_EXCH_STOCKS')
            row['linear_valuation_supported'] = linear
            if not linear:
                row['notional_within_limit'] = False
            return row
        result = namespace['search'](lambda path, body: cache[path] if path in cache and body is None else bounded(path, body),
                                     reviewed, identity_ok, now)
        result.update(catalog_count=len(symbols), sampled_symbols=candidates, prior_rejected_symbols_skipped=sorted(PREVIOUS),
                      coverage='bounded four-instrument sample, not exhaustive', provider_attempts=attempts)
        return result
    except Exception as error:
        reason = str(error) if isinstance(error, ValueError) and re.fullmatch(r'[A-Z][A-Z0-9_]{1,96}', str(error)) else 'CATALOG_SEARCH_FAILED'
        return dict(status='BLOCKED', reason=reason, catalog_diagnostic=catalog_diagnostic,
                    provider_attempts=attempts, retries=0,
                    trade_endpoint_calls=0, real_account_requests=0, writes=0, execution_authorized=False)


def main():
    base = Path(__file__).resolve().parent
    arguments = sys.argv[1:]
    if arguments not in ([], ['--check'], ['--liquid-sample'], ['--liquid-sample', '--check'],
                         ['--liquid-sample-v2'], ['--liquid-sample-v2', '--check']):
        raise SystemExit('UNSUPPORTED_ARGUMENT')
    liquid = any(value in arguments for value in ('--liquid-sample', '--liquid-sample-v2'))
    root = base.parents[4]
    previous = (base.parent / 'demo-instrument-search.py').read_text().split('\ndef main():')[0]
    maintenance = (root / 'deploy/ovh/metaapi-token-maintenance.py').read_text()
    preflight = (root / 'deploy/ovh/metaapi-demo-preflight.py').read_text()
    start, end = preflight.index('module_spec ='), preflight.index('DEMO_KEYS =')
    preflight = preflight[:start] + 'maintenance=__import__("midas_metaapi_maintenance")\n\n' + preflight[end:]
    source = Path(__file__).read_text().split('\ndef main():')[0]
    if liquid:
        # A distinct bounded sample, not a retry of the rejected contracts.
        source += "\nPREVIOUS = PREVIOUS | frozenset(('TRXUSD','XTZUSD','NEOUSD','DOTUSD'))\n"
        source += "PRIORITY = ('ETHUSD','BTCUSD','BNBUSD','AVAXUSD','SOLUSD','LINKUSD')\n"
    remote = '''import resource,sys,time,types,urllib.parse,urllib.request,urllib.error,email.utils
resource.setrlimit(resource.RLIMIT_CORE,(0,0))
m=types.ModuleType('midas_metaapi_maintenance');m.__file__='/audited/maintenance.py';sys.modules[m.__name__]=m
exec(compile(MAINTENANCE,m.__file__,'exec'),m.__dict__)
p=types.ModuleType('demo_preflight');exec(compile(PREFLIGHT,'/audited/preflight.py','exec'),p.__dict__)
exec(compile(SOURCE,'/audited/catalog.py','exec'))
retry_after=None
try:
 production=m.parse_vault(m.private_read(m.ROOT/'runtime/.env'));risk=m.protected_runtime(production)
 demo=p.parse_demo(m.private_read(m.ROOT/'runtime/metaapi-demo.env'))
 m.require(demo['METAAPI_DEMO_ACCOUNT_ID']!=production['METAAPI_ACCOUNT_ID'] and demo['METAAPI_DEMO_TOKEN']!=production['METAAPI_TOKEN'],'DEMO_MUST_DIFFER')
 m.token_claims(demo['METAAPI_DEMO_TOKEN'],demo['METAAPI_DEMO_ACCOUNT_ID'],time.time())
 env={**production,'METAAPI_ACCOUNT_ID':demo['METAAPI_DEMO_ACCOUNT_ID'],'METAAPI_REGION':demo['METAAPI_DEMO_REGION']}
 def identity(a):
  return isinstance(a,dict) and a.get('type')=='ACCOUNT_TRADE_MODE_DEMO' and a.get('platform')==demo['METAAPI_DEMO_PLATFORM']=='mt5' and str(a.get('login'))==demo['METAAPI_DEMO_LOGIN'] and a.get('server')==demo['METAAPI_DEMO_SERVER'] and 'vantage' in str(a.get('broker','')).lower() and a.get('tradeAllowed') is True and a.get('investorMode') is False
 def call(path,body):
  global retry_after
  if body is not None:
   m.require(path=='/calculate-margin','ENDPOINT_FORBIDDEN')
  else:
   m.require(path in ('/account-information','/positions','/orders','/symbols') or re.fullmatch(r'/symbols/[A-Za-z0-9#.&+_:\\-]{1,32}/(?:specification|current-price)',path),'ENDPOINT_FORBIDDEN')
  # Quote each literal broker symbol; it must not become a URL fragment/query.
  if path.startswith('/symbols/'):
   parts=path.split('/');path='/symbols/'+urllib.parse.quote(parts[2],safe='')+'/'+parts[3]
  url='https://mt-client-api-v1.'+env['METAAPI_REGION']+'.agiliumtrade.ai/users/current/accounts/'+env['METAAPI_ACCOUNT_ID']+path
  req=urllib.request.Request(url,data=json.dumps(body).encode() if body is not None else None,headers={'auth-token':demo['METAAPI_DEMO_TOKEN'],'Accept':'application/json','Content-Type':'application/json'})
  try:
   with urllib.request.build_opener(m.NoRedirect).open(req,timeout=10) as response:
    data=response.read(2000001);m.require(response.status==200 and len(data)<=2000000,'PROVIDER_RESPONSE')
    return json.loads(data)
  except urllib.error.HTTPError as error:
   if error.code==429:
    raw=error.headers.get('Retry-After','')
    retry_after=float(raw) if re.fullmatch(r'[0-9]{1,8}(?:\\.[0-9]{1,3})?',raw) else None
   raise ValueError('METAAPI_HTTP_'+str(error.code)) from None
 result=catalog_search(call,lambda symbol,spec,quote,now:m.quote_review(symbol,spec,quote,env,risk,now),identity,lambda:datetime.datetime.now(datetime.timezone.utc),PREVIOUS_SOURCE)
 result['guards']='false/A/DENIED; global halt true';result['retry_after_seconds']=retry_after
except Exception as error:
 reason=str(error) if isinstance(error,ValueError) and re.fullmatch(r'[A-Z][A-Z0-9_]{1,96}',str(error)) else 'READ_ONLY_PREFLIGHT_FAILED'
 result={'status':'BLOCKED','reason':reason,'trade_endpoint_calls':0,'real_account_requests':0,'writes':0}
result['checked_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
print(json.dumps(result,allow_nan=False))
'''
    replacements = dict(MAINTENANCE=maintenance, PREFLIGHT=preflight, SOURCE=source, PREVIOUS_SOURCE=previous)
    remote = re.sub(r'\b(MAINTENANCE|PREFLIGHT|PREVIOUS_SOURCE|SOURCE)\b', lambda match: repr(replacements[match[0]]), remote)
    compile(remote, '/audited/remote-catalog.py', 'exec')
    if '--check' in arguments:
        print('REMOTE_SYNTAX_AND_LOCAL_PATHS_PASS; no SSH or provider call')
        return 0
    output_path = base / ('catalog-liquid-search-v2.json' if '--liquid-sample-v2' in arguments else
                          'catalog-liquid-search.json' if liquid else 'catalog-search.json')
    if output_path.exists():
        raise SystemExit('RECEIPT_EXISTS; no request made')
    process = subprocess.run(['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','purama-ovh','python3 -B -'],
                             input=remote,text=True,capture_output=True,timeout=220)
    if process.returncode:
        raise SystemExit('READ_ONLY_HELPER_FAILED; private stderr withheld')
    receipt = json.loads(process.stdout)
    with output_path.open('x') as output:
        json.dump(receipt,output,indent=2,allow_nan=False);output.write('\n')
    print(json.dumps(receipt,allow_nan=False))
    return 0 if receipt['status']=='PASS_READ_ONLY_CANDIDATE' else 2


if __name__=='__main__':
    raise SystemExit(main())
