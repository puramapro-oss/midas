#!/usr/bin/env python3
"""Bounded new stock sample on the verified demo, with safe provider errors."""
import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess

def search(m, p):
    import time, urllib.request, urllib.parse, urllib.error, math
    result={'status':'BLOCKED','instruments':[],'attempts':0,'retries':0,'orders_sent':0,'real_account_requests':0,'writes':0,'execution_authorized':False}
    production=m.parse_vault(m.private_read(m.ROOT/'runtime/.env'))
    risk=m.protected_runtime(production)
    demo=p.parse_demo(m.private_read(m.ROOT/'runtime/metaapi-demo.env'))
    m.require(demo['METAAPI_DEMO_ACCOUNT_ID']!=production['METAAPI_ACCOUNT_ID'] and demo['METAAPI_DEMO_TOKEN']!=production['METAAPI_TOKEN'],'DEMO_MUST_DIFFER')
    m.token_claims(demo['METAAPI_DEMO_TOKEN'],demo['METAAPI_DEMO_ACCOUNT_ID'],time.time())
    env={**production,'METAAPI_ACCOUNT_ID':demo['METAAPI_DEMO_ACCOUNT_ID'],'METAAPI_REGION':demo['METAAPI_DEMO_REGION']}
    result['limits']={field:min(float(risk[field]),float(env['MIDAS_VANTAGE_RISK_'+suffix])) for field,suffix in [('max_order_notional','MAX_ORDER_NOTIONAL'),('max_data_age_ms','MAX_DATA_AGE_MS'),('max_spread_bps','MAX_SPREAD_BPS'),('max_slippage_bps','MAX_SLIPPAGE_BPS')]}
    def call(path,body=None):
        m.require(result['attempts']<24,'REQUEST_BUDGET_EXCEEDED')
        m.require((body is not None and path=='/calculate-margin') or (body is None and (path in ('/account-information','/positions','/orders','/symbols') or re.fullmatch(r'/symbols/[A-Za-z0-9#.&+_:\-]{1,32}/(?:specification|current-price)',path))),'ENDPOINT_FORBIDDEN')
        result['attempts']+=1
        if path.startswith('/symbols/'):
            parts=path.split('/');path='/symbols/'+urllib.parse.quote(parts[2],safe='')+'/'+parts[3]
        url='https://mt-client-api-v1.'+env['METAAPI_REGION']+'.agiliumtrade.ai/users/current/accounts/'+env['METAAPI_ACCOUNT_ID']+path
        req=urllib.request.Request(url,data=json.dumps(body).encode() if body is not None else None,headers={'auth-token':demo['METAAPI_DEMO_TOKEN'],'Accept':'application/json','Content-Type':'application/json'})
        try:
            with urllib.request.build_opener(m.NoRedirect).open(req,timeout=15) as response:
                data=response.read(2000001);m.require(response.status==200 and len(data)<=2000000,'PROVIDER_RESPONSE');return json.loads(data)
        except urllib.error.HTTPError as error:raise ValueError('METAAPI_HTTP_'+str(error.code)) from None
        except TimeoutError:raise ValueError('METAAPI_TRANSPORT_TIMEOUT') from None
        except urllib.error.URLError:raise ValueError('METAAPI_TRANSPORT_URL_ERROR') from None
    try:
        account=call('/account-information')
        m.require(isinstance(account,dict) and account.get('type')=='ACCOUNT_TRADE_MODE_DEMO' and account.get('platform')==demo['METAAPI_DEMO_PLATFORM']=='mt5' and str(account.get('login'))==demo['METAAPI_DEMO_LOGIN'] and account.get('server')==demo['METAAPI_DEMO_SERVER'] and 'vantage' in str(account.get('broker','')).lower() and account.get('tradeAllowed') is True and account.get('investorMode') is False,'DEMO_IDENTITY_OR_PERMISSION')
        result['identity']='MT5_DEMO_VERIFIED_DISTINCT';result['trade_allowed']=True;result['investor_mode']=False
        for endpoint in ['/positions','/orders']:
            rows=call(endpoint);m.require(isinstance(rows,list) and not rows,'DEMO_MUST_BE_EMPTY')
        symbols=call('/symbols')
        m.require(isinstance(symbols,list) and 0<len(symbols)<=10000 and all(isinstance(s,str) and re.fullmatch(r'(?=.*[A-Za-z0-9])[A-Za-z0-9#.&+_:\-]{1,32}',s) for s in symbols),'CATALOG_INVALID')
        priorities=('AAPL','MSFT','NVDA','AMZN','GOOGL','META','TSLA','NFLX','AMD','INTC','CSCO','ORCL')
        matches=[s for s in symbols if re.split(r'[.#_-]',s)[0] in priorities and not s.endswith('.24H')]
        matches.sort(key=lambda s:(priorities.index(re.split(r'[.#_-]',s)[0]),s))
        result['catalog_count']=len(symbols);result['stock_matches']=matches;result['coverage']='at most eight previously untested stock contracts; not exhaustive'
        for symbol in matches[:8]:
            if result['attempts']>21:break
            stage='specification'
            try:
                spec=call('/symbols/'+symbol+'/specification')
                m.require(isinstance(spec,dict),'SPECIFICATION_INVALID')
                if spec.get('profitCurrency')!='USD':
                    result['instruments'].append({'symbol':symbol,'status':'BLOCKED','reason':'NON_USD_PROFIT_CURRENCY'});continue
                stage='current-price';quote=call('/symbols/'+symbol+'/current-price')
                row=m.quote_review(symbol,spec,quote,env,risk,datetime.datetime.now(datetime.timezone.utc))
                row['linear_valuation_supported']=spec.get('priceCalculationMode') in ('SYMBOL_CALC_MODE_FOREX','SYMBOL_CALC_MODE_FOREX_NO_LEVERAGE','SYMBOL_CALC_MODE_CFD','SYMBOL_CALC_MODE_CFDINDEX','SYMBOL_CALC_MODE_CFDLEVERAGE','SYMBOL_CALC_MODE_EXCH_STOCKS')
                result['instruments'].append(row)
                gates=['fresh','notional_within_limit','spread_within_limit','estimated_slippage_within_limit','market_orders_declared_supported','full_trading_mode_declared','sl_tp_declared_supported','linear_valuation_supported']
                if not all(row.get(k) is True for k in gates) or account.get('currency')!='USD':continue
                m.require(spec['minVolume']<=spec['maxVolume'],'VOLUME_RANGE')
                stage='calculate-margin';margin=call('/calculate-margin',{'symbol':symbol,'type':'ORDER_TYPE_BUY','volume':spec['minVolume'],'openPrice':quote['ask']})
                values=[margin.get('margin') if isinstance(margin,dict) else None,account.get('freeMargin')]
                m.require(all(type(v) in (int,float) and math.isfinite(v) and v>=0 for v in values),'MARGIN_RESPONSE')
                row['margin_required_usd']=values[0];row['free_margin_sufficient']=values[1]>values[0]
                final=m.quote_review(symbol,spec,quote,env,risk,datetime.datetime.now(datetime.timezone.utc));row['quote_age_after_margin_ms']=final['quote_age_ms']
                if final['fresh'] and row['free_margin_sufficient']:
                    result.update(status='PASS_READ_ONLY_CANDIDATE',selected_symbol=symbol,sl_tp='DECLARED_ONLY_NOT_EXECUTED');break
            except ValueError as error:
                code=str(error) if re.fullmatch(r'[A-Z][A-Z0-9_]{1,96}',str(error)) else 'SAFE_REVIEW_ERROR'
                result['instruments'].append({'symbol':symbol,'stage':stage,'status':'BLOCKED','reason':code})
                if code in ('METAAPI_HTTP_401','METAAPI_HTTP_403','METAAPI_HTTP_429'):break
        if result['status']=='BLOCKED':result['reason']='NO_ADMISSIBLE_STOCK_IN_BOUNDED_SAMPLE'
    except Exception as error:
        result['reason']=str(error) if isinstance(error,ValueError) and re.fullmatch(r'[A-Z][A-Z0-9_]{1,96}',str(error)) else 'SAFE_PREFLIGHT_ERROR'
        result['error_class']=type(error).__name__
    result['checked_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
    result['guards']='false/A/DENIED; global halt true'
    return result

if __name__=='__main__':
    base=Path(__file__).resolve().parent;root=base.parents[1]
    maintenance=(root/'deploy/ovh/metaapi-token-maintenance.py').read_text()
    preflight=(root/'deploy/ovh/metaapi-demo-preflight.py').read_text()
    start,end=preflight.index('module_spec ='),preflight.index('DEMO_KEYS =')
    preflight=preflight[:start]+'maintenance=__import__("midas_metaapi_maintenance")\n\n'+preflight[end:]
    source=Path(__file__).read_text().split("\nif __name__==")[0]
    remote='import resource,types,sys\nresource.setrlimit(resource.RLIMIT_CORE,(0,0))\nm=types.ModuleType("midas_metaapi_maintenance");m.__file__="/audited/maintenance.py";sys.modules[m.__name__]=m\nexec('+repr(maintenance)+',m.__dict__)\np=types.ModuleType("preflight");exec('+repr(preflight)+',p.__dict__)\nexec('+repr(source)+')\nprint(json.dumps(search(m,p),allow_nan=False))\n'
    compile(remote,'remote-demo-stocks','exec')
    assert not (base/'demo-liquid-stock-search.json').exists(),'RECEIPT_EXISTS'
    process=subprocess.run(['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','purama-ovh','python3 -B -'],input=remote,text=True,capture_output=True,timeout=270)
    assert process.returncode==0,'PRIVATE_HELPER_FAILED'
    receipt=json.loads(process.stdout)
    (base/'demo-liquid-stock-search.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt))
