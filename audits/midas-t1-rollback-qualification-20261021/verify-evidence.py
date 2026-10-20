"""Verify recorded T1 qualification evidence without remote operations."""
import hashlib, json, subprocess
from pathlib import Path

base=Path(__file__).resolve().parent
seal=json.loads((base/'evidence-sha256.json').read_text())
for name,digest in seal.items():
    path=base/name
    assert path.is_file() and not path.is_symlink(),name
    assert hashlib.sha256(path.read_bytes()).hexdigest()==digest,name
actual={str(x.relative_to(base)) for x in base.rglob('*') if x.is_file() and x.name!='evidence-sha256.json'}
assert set(seal)==actual,'EVIDENCE_FILE_SET_CHANGED'
pin=json.loads((base/'candidate-pin.json').read_text())
assert pin['candidate']=='5cad23907f92c1321b2aedb5781a5c4fb79f830f'
assert pin['image_digest'] is None and pin['deployed'] is False and pin['live'] is False
for entry in pin['ledger_files']:
    data=subprocess.check_output(['git','show',pin['candidate']+':'+entry['path']],cwd=base)
    assert hashlib.sha256(data).hexdigest()==entry['sha256']
counts={}
for name,expected in [('native-tests.json',26),('native-restore.json',6)]:
    report=json.loads((base/name).read_text())
    assert report['status']=='PASS' and report['count']==expected
    assert len(report['tests'])==expected and all(x['pass'] for x in report['tests'])
    counts[name]=expected
for name,expected in [('seed-results.json',17),('replay-results.json',3)]:
    report=json.loads((base/'transport'/name).read_text())
    assert report['status']=='PASS' and report['fatal'] is None
    assert len(report['checks'])==expected and all(x['status']=='PASS' for x in report['checks'])
    assert report['provider_network_calls']==report['real_financial_orders']==report['real_payments']==0
    assert report['releases']['fallback']==pin['candidate']
    counts[name]=expected
end=json.loads((base/'native-teardown.json').read_text())
assert all(end[k] for k in ['fixture_removed','other_containers_unchanged','volumes_unchanged','guards_pass'])
assert not end['deployed'] and not end['production_sql_executed']
assert end['build_deficit_bytes']>0
print(json.dumps({'status':'PASS_EVIDENCE_INTEGRITY','sealed_files':len(seal),
    'native_and_transport_checks':sum(counts.values()),'counts':counts,
    'image_build':'BLOCKED_CAPACITY','deployment':'NOT_PERFORMED'}))
