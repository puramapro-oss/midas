#!/usr/bin/env python3
"""Read-only production preflight; never applies migrations or calls trade endpoints."""

from __future__ import annotations

import json
from pathlib import Path
import subprocess


SSH = [
    "ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=10", "purama-ovh",
]


def main() -> None:
    base = Path(__file__).resolve().parent
    remote = r'''import datetime,json,shutil,subprocess,urllib.request
names=['purama-midas','purama-midas-watchdog','purama-midas-live-worker','purama-midas-analysis-worker']
def execute(args,*,data=None):
 return subprocess.run(args,input=data,text=True,capture_output=True,check=True).stdout
def http(url):
 with urllib.request.urlopen(url,timeout=20) as response:
  return {'status':response.status,'url':url}
rows=json.loads(execute(['docker','inspect',*names]))
services=[]
for row in rows:
 env=dict(item.split('=',1) for item in row['Config']['Env'] if '=' in item)
 services.append({'name':row['Name'].lstrip('/'),'tag':row['Config']['Image'],'image':row['Image'],
  'state':row['State']['Status'],'health':row['State']['Health']['Status'],
  'restarts':row['RestartCount'],'startedAt':row['State']['StartedAt'],
  'guards':{'LIVE_TRADING_ENABLED':env.get('LIVE_TRADING_ENABLED'),
            'NIYAMA_LIVE_EXECUTION':env.get('NIYAMA_LIVE_EXECUTION'),
            'MIDAS_D2_DECISION':env.get('MIDAS_D2_DECISION')}})
heartbeats={}
for name,path in [('purama-midas-watchdog','/tmp/midas-watchdog.heartbeat'),
                  ('purama-midas-analysis-worker','/tmp/midas-analysis-worker.heartbeat')]:
 value=execute(['docker','exec',name,'node','-e',
  "const f=require('node:fs');try{const t=Date.parse(f.readFileSync(process.argv[1],'utf8'));console.log(Date.now()-t)}catch{console.log('absent')}",path]).strip()
 heartbeats[name]=None if value=='absent' else int(value)
logs=subprocess.run(['docker','logs','--since','10m','purama-midas-live-worker'],text=True,capture_output=True)
events=[]
for line in (logs.stdout+'\n'+logs.stderr).splitlines():
 try:
  row=json.loads(line)
  if row.get('component')=='midas-live-worker': events.append(row)
 except json.JSONDecodeError: pass
sql="""SELECT filename||'|'||checksum||'|'||count(*) FROM public.midas_schema_migrations WHERE filename IN ('20261020170000_stripe_webhook_ledger.sql','20261020190000_live_execution_identity_guards.sql','20261025093000_client_legal_write_boundary.sql','20261025120000_live_execution_state_machine.sql') GROUP BY filename,checksum ORDER BY filename;
SELECT jsonb_build_object('ledger',to_regclass('midas.stripe_webhook_events') IS NOT NULL,'ledger_rls',(SELECT relrowsecurity FROM pg_class WHERE oid='midas.stripe_webhook_events'::regclass),'claim',to_regprocedure('midas.claim_stripe_webhook_event(text,text,text,text,uuid)') IS NOT NULL,'guarded',EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='midas' AND p.proname='prepare_live_execution_intent_guarded'),'legal',EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='midas' AND p.proname='schedule_account_deletion'),'state_trigger',EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='enforce_live_execution_state_transition' AND NOT tgisinternal));"""
database=execute(['docker','exec','-i','purama-midas-supabase-db-production','psql','-X','-U','supabase_admin','-d','postgres','-At','-v','ON_ERROR_STOP=1'],data=sql).splitlines()
expected={
 '20261020170000_stripe_webhook_ledger.sql':'a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f',
 '20261020190000_live_execution_identity_guards.sql':'539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1',
 '20261025093000_client_legal_write_boundary.sql':'050bc6438640ab9fb97e203b1fc468802f1bb2b01613516b54354639bcde1829',
 '20261025120000_live_execution_state_machine.sql':'287f804a5f9b05cabafa0f6f9005fa276aca234f14a00aebda288c018d892789'}
registered={}
for line in database[:4]:
 filename,checksum,count=line.split('|')
 assert count=='1' and filename not in registered
 registered[filename]=checksum
assert registered==expected, 'MIGRATION_REGISTRY_DRIFT'
objects=json.loads(database[4])
assert all(objects.values()), 'MIGRATION_OBJECT_MISSING'
assert all(s['state']=='running' and s['health']=='healthy' and s['restarts']==0 for s in services)
assert all(s['guards']=={'LIVE_TRADING_ENABLED':'false','NIYAMA_LIVE_EXECUTION':'DENIED','MIDAS_D2_DECISION':'A'} for s in services)
receipt={'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),
 'status':'PASS_READ_ONLY_PREFLIGHT','services':services,'https':http('https://midas.purama.dev/'),
 'api':http('https://midas.purama.dev/api/status'),'heartbeats_age_ms':heartbeats,
 'live_reconciliation_10m':{'cycles':len(events),'ok':sum(e.get('ok') is True for e in events),
  'bad':sum(e.get('ok') is not True for e in events),
  'lastObservedAt':next((e.get('observedAt') for e in reversed(events) if e.get('ok') is True),None),
  'statuses':sorted({e.get('status') for e in events if isinstance(e.get('status'),int)})},
 'migrations_registered_exact':4,'migration_objects':objects,'migrations_run':0,
 'root_free_bytes':shutil.disk_usage('/').free,'data_free_bytes':shutil.disk_usage('/srv/purama-data').free,
 'operating_reserve_bytes':8*1024**3,'orders_sent':0}
print(json.dumps(receipt,sort_keys=True))
'''
    completed = subprocess.run(SSH + ["python3", "-B", "-"], input=remote, text=True, capture_output=True)
    if completed.returncode != 0:
        raise SystemExit("read-only production preflight failed; private stderr withheld")
    receipt = json.loads(completed.stdout)
    (base / "production-readonly-preflight-receipt.json").write_text(
        json.dumps(receipt, indent=2, sort_keys=True) + "\n"
    )
    print(json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    main()
