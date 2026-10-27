#!/usr/bin/env python3
"""One account GET: explain the remaining demo currency gate without orders."""
import datetime
import json
from pathlib import Path
import subprocess

def check(m, p):
    import time
    production=m.parse_vault(m.private_read(m.ROOT/'runtime/.env'))
    m.protected_runtime(production)
    demo=p.parse_demo(m.private_read(m.ROOT/'runtime/metaapi-demo.env'))
    m.require(demo['METAAPI_DEMO_ACCOUNT_ID']!=production['METAAPI_ACCOUNT_ID'] and demo['METAAPI_DEMO_TOKEN']!=production['METAAPI_TOKEN'],'DEMO_MUST_DIFFER')
    m.token_claims(demo['METAAPI_DEMO_TOKEN'],demo['METAAPI_DEMO_ACCOUNT_ID'],time.time())
    env={**production,'METAAPI_ACCOUNT_ID':demo['METAAPI_DEMO_ACCOUNT_ID'],'METAAPI_REGION':demo['METAAPI_DEMO_REGION']}
    account=m.provider_call(env,demo['METAAPI_DEMO_TOKEN'],'/account-information')
    m.require(isinstance(account,dict) and account.get('type')=='ACCOUNT_TRADE_MODE_DEMO' and account.get('platform')==demo['METAAPI_DEMO_PLATFORM']=='mt5' and str(account.get('login'))==demo['METAAPI_DEMO_LOGIN'] and account.get('server')==demo['METAAPI_DEMO_SERVER'] and 'vantage' in str(account.get('broker','')).lower() and account.get('tradeAllowed') is True and account.get('investorMode') is False,'DEMO_IDENTITY_OR_PERMISSION')
    currency=account.get('currency')
    m.require(isinstance(currency,str) and len(currency)==3 and currency.isalpha() and currency.isupper(),'INVALID_CURRENCY')
    return {'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'identity':'MT5_DEMO_VERIFIED_DISTINCT','status':'PASS' if currency=='USD' else 'BLOCKED','account_currency':currency,'candidate_required_currency':'USD','reason':None if currency=='USD' else 'METAAPI_RISK_CURRENCY_UNSUPPORTED','provider_requests':1,'orders_sent':0,'writes':0,'real_account_requests':0,'guards':'false/A/DENIED; global halt true'}

if __name__=='__main__':
    base=Path(__file__).resolve().parent;root=base.parents[1]
    maintenance=(root/'deploy/ovh/metaapi-token-maintenance.py').read_text()
    preflight=(root/'deploy/ovh/metaapi-demo-preflight.py').read_text()
    start,end=preflight.index('module_spec ='),preflight.index('DEMO_KEYS =')
    preflight=preflight[:start]+'maintenance=__import__("midas_metaapi_maintenance")\n\n'+preflight[end:]
    source=Path(__file__).read_text().split("\nif __name__==")[0]
    remote='import resource,types,sys\nresource.setrlimit(resource.RLIMIT_CORE,(0,0))\nm=types.ModuleType("midas_metaapi_maintenance");m.__file__="/audited/maintenance.py";sys.modules[m.__name__]=m\nexec('+repr(maintenance)+',m.__dict__)\np=types.ModuleType("preflight");exec('+repr(preflight)+',p.__dict__)\nexec('+repr(source)+')\ntry:\n print(json.dumps(check(m,p),allow_nan=False))\nexcept Exception as error:\n print(json.dumps({"status":"BLOCKED","reason":"PRIVATE_CURRENCY_CHECK_FAILED","error_class":type(error).__name__}))\n'
    output=base/'demo-currency-check.json';assert not output.exists(),'RECEIPT_EXISTS'
    process=subprocess.run(['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','purama-ovh','python3','-B','-'],input=remote,text=True,capture_output=True,timeout=60)
    assert process.returncode==0,'PRIVATE_HELPER_FAILED'
    receipt=json.loads(process.stdout);output.write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))
