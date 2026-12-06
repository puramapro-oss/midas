#!/usr/bin/env python3
"""Bounded read-only MT5-DEMO search. No retries, subscriptions or trade path.

Only audited server helpers consume protected credentials. This wrapper receives
fixed redacted results, not tokens, account IDs or arbitrary provider bodies.
Exit 2 means a receipt exists but qualification is BLOCKED, never PASS.
"""
import datetime
import json
from pathlib import Path
import subprocess

SYMBOLS = ("LTCUSD", "ADAUSD", "XLMUSD", "BCHUSD")


def search(call, review, identity_ok, now):
    result = {"provider_attempts": 0, "retries": 0, "trade_endpoint_calls": 0,
              "real_account_requests": 0, "writes": 0, "instruments": [],
              "execution_authorized": False, "broker_sl_tp_verified": False,
              "limits_scope": "existing conservative diagnostic limits, not demo authorization"}

    def bounded(path, body=None):
        if result["provider_attempts"] >= 13:
            raise ValueError("REQUEST_BUDGET_EXCEEDED")
        result["provider_attempts"] += 1
        return call(path, body)

    try:
        account = bounded('/account-information')
        if not identity_ok(account):
            raise ValueError('DEMO_IDENTITY_OR_PERMISSION')
        result['identity'] = 'MT5_DEMO_VERIFIED_DISTINCT'
        for path in ['/positions', '/orders']:
            items = bounded(path)
            if not isinstance(items, list) or items:
                raise ValueError('DEMO_MUST_BE_EMPTY')
        for symbol in SYMBOLS:
            try:
                spec = bounded(f'/symbols/{symbol}/specification')
                quote = bounded(f'/symbols/{symbol}/current-price')
            except ValueError as error:
                if str(error) != 'METAAPI_HTTP_404':
                    raise
                result['instruments'].append({'symbol': symbol, 'status': 'UNAVAILABLE_404'})
                continue
            if not isinstance(spec, dict) or not isinstance(quote, dict):
                raise ValueError('MARKET_RESPONSE')
            row = review(symbol, spec, quote, now())
            result['instruments'].append(row)
            gates = ['fresh', 'notional_within_limit', 'spread_within_limit',
                     'estimated_slippage_within_limit', 'market_orders_declared_supported',
                     'full_trading_mode_declared', 'sl_tp_declared_supported']
            # A USD margin is not comparable to an unknown account currency.
            if not all(row.get(key) is True for key in gates) or account.get('currency') != 'USD':
                continue
            if (spec['minVolume'] > spec['maxVolume'] or
                    not isinstance(row.get('minimum_stop_distance'), (int, float))):
                continue
            margin = bounded('/calculate-margin', {'symbol': symbol, 'type': 'ORDER_TYPE_BUY',
                                                   'volume': spec['minVolume'], 'openPrice': quote['ask']})
            # Only actual numeric finite values; bool/string/NaN must fail.
            import math
            values = [margin.get('margin') if isinstance(margin, dict) else None, account.get('freeMargin')]
            if not all(type(value) in (int, float) and math.isfinite(value) and value >= 0 for value in values):
                raise ValueError('MARGIN_RESPONSE')
            row['margin_required_usd'] = values[0]
            row['free_margin_sufficient'] = values[1] > values[0]
            # Re-evaluate age after the margin call, without another quote or
            # changing the price/margin input. A stale success is not a PASS.
            final_review = review(symbol, spec, quote, now())
            row['quote_age_after_margin_ms'] = final_review['quote_age_ms']
            if final_review['fresh'] and row['free_margin_sufficient']:
                result.update(status='PASS_READ_ONLY_CANDIDATE', selected_symbol=symbol,
                              margin='PASS_READ_ONLY', native_sl_tp='DECLARED_ONLY_NOT_EXECUTED')
                return result
        result.update(status='BLOCKED_NO_ADMISSIBLE_INSTRUMENT', margin='NOT_QUALIFIED')
    except Exception as error:
        import re
        reason = str(error) if isinstance(error, ValueError) and re.fullmatch(r'[A-Z][A-Z0-9_]{1,96}', str(error)) else 'READ_ONLY_SEARCH_FAILED'
        result.update(status='BLOCKED', reason=reason)
    return result


def main():
    base = Path(__file__).resolve().parent
    root = base.parents[3]
    maintenance = (root / 'deploy/ovh/metaapi-token-maintenance.py').read_text()
    preflight = (root / 'deploy/ovh/metaapi-demo-preflight.py').read_text()
    start, end = preflight.index('module_spec ='), preflight.index('DEMO_KEYS =')
    adapted = preflight[:start] + 'maintenance = __import__("midas_metaapi_maintenance")\n\n' + preflight[end:]
    source = Path(__file__).read_text().split('\ndef main():')[0]
    remote = '''import resource,sys,time,types
resource.setrlimit(resource.RLIMIT_CORE,(0,0))
m=types.ModuleType('midas_metaapi_maintenance');m.__file__='/nonexistent/audited/maintenance.py'
sys.modules[m.__name__]=m
exec(compile(MAINTENANCE,m.__file__,'exec'),m.__dict__)
p=types.ModuleType('midas_demo_preflight');p.__file__='/nonexistent/audited/preflight.py'
exec(compile(PREFLIGHT,p.__file__,'exec'),p.__dict__)
exec(compile(SEARCH,'/nonexistent/audited/search.py','exec'))
try:
 production=m.parse_vault(m.private_read(m.ROOT/'runtime/.env'))
 risk=m.protected_runtime(production)
 demo=p.parse_demo(m.private_read(m.ROOT/'runtime/metaapi-demo.env'))
 m.require(demo['METAAPI_DEMO_ACCOUNT_ID']!=production['METAAPI_ACCOUNT_ID'] and demo['METAAPI_DEMO_TOKEN']!=production['METAAPI_TOKEN'],'DEMO_MUST_DIFFER')
 m.token_claims(demo['METAAPI_DEMO_TOKEN'],demo['METAAPI_DEMO_ACCOUNT_ID'],time.time())
 env={**production,'METAAPI_ACCOUNT_ID':demo['METAAPI_DEMO_ACCOUNT_ID'],'METAAPI_REGION':demo['METAAPI_DEMO_REGION']}
 def identity(a):
  return isinstance(a,dict) and a.get('type')=='ACCOUNT_TRADE_MODE_DEMO' and a.get('platform')==demo['METAAPI_DEMO_PLATFORM']=='mt5' and str(a.get('login'))==demo['METAAPI_DEMO_LOGIN'] and a.get('server')==demo['METAAPI_DEMO_SERVER'] and 'vantage' in str(a.get('broker','')).lower() and a.get('tradeAllowed') is True and a.get('investorMode') is False
 result=search(lambda path,body:m.provider_call(env,demo['METAAPI_DEMO_TOKEN'],path,body),lambda symbol,spec,quote,now:m.quote_review(symbol,spec,quote,env,risk,now),identity,lambda:datetime.datetime.now(datetime.timezone.utc))
 result['guards']='false/A/DENIED; global halt true'
except Exception as error:
 import re
 reason=str(error) if isinstance(error,ValueError) and re.fullmatch(r'[A-Z][A-Z0-9_]{1,96}',str(error)) else 'READ_ONLY_PREFLIGHT_FAILED'
 result={'status':'BLOCKED','reason':reason,'trade_endpoint_calls':0,'real_account_requests':0,'writes':0}
result['checked_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
print(json.dumps(result,allow_nan=False))
'''.replace('MAINTENANCE', repr(maintenance)).replace('PREFLIGHT', repr(adapted)).replace('SEARCH', repr(source))
    process = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
                              '-o', 'ConnectTimeout=10', 'purama-ovh', 'python3 -B -'],
                             input=remote, text=True, capture_output=True, timeout=230)
    if process.returncode:
        raise SystemExit('READ_ONLY_HELPER_FAILED; private stderr withheld')
    receipt = json.loads(process.stdout)
    with (base / 'demo-instrument-search.json').open('x') as output:
        json.dump(receipt, output, indent=2, allow_nan=False); output.write('\n')
    print(json.dumps(receipt, allow_nan=False))
    return 0 if receipt['status'] == 'PASS_READ_ONLY_CANDIDATE' else 2


if __name__ == '__main__':
    raise SystemExit(main())
