"""Reconcile historical immutable evidence without executing product code."""
import collections
import hashlib
import json
from pathlib import Path
import subprocess
import datetime

ROOT = Path('/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012')
QA = Path(__file__).resolve().parent
OUT = QA / 'authenticated-626a02c'
SHA = '626a02c065a9d675130a9075d64363fb38e76d90'
OLD = 'c6d17641ab3a8680028c93d9e83613cfe9a3ca65'
GATES = 'audits/midas-t1-20261012/integrated-gates/'

def digest(b): return hashlib.sha256(b).hexdigest()
def blob(sha, path):
    assert not any(x.startswith('.env') for x in Path(path).parts)
    return subprocess.check_output(['git', 'show', sha + ':' + path], cwd=ROOT)
def read(path): return json.loads((ROOT / path).read_text())
def save(name, value): (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
def artifact(path):
    body = (ROOT / path).read_bytes()
    assert body == blob(SHA, path), path + ' evidence not committed'
    return {'path': path, 'sha256': digest(body)}

assert subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT).decode().strip() == SHA
assert not subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT)
reference = read(GATES + '2026-10-13T02-30-55-902Z-publicE2E.json')
current = reference['inputs']
for path, expected in current.items():
    assert digest((ROOT / path).read_bytes()) == expected == digest(blob(SHA, path)), path
for dep in reference['dependencies'].values():
    for path, expected in dep['files']:
        assert digest((Path(dep['directory']) / path).read_bytes()) == expected
assert digest((ROOT / 'node_modules/.package-lock.json').read_bytes()) == reference['installedLockSha256']
names = {
 'unit':'2026-10-13T02-13-05-001Z-unit', 'react':'2026-10-13T02-13-20-828Z-react',
 'paper':'2026-10-13T02-13-24-873Z-paper', 'historical':'2026-10-13T02-13-27-179Z-historical',
 'serviceWorker':'2026-10-13T02-13-27-655Z-serviceWorker',
 'authFixtures':'2026-10-13T02-27-07-567Z-authFixtures',
 'lint':'2026-10-13T02-28-07-071Z-lint', 'publicBuild':'2026-10-13T02-30-31-319Z-publicBuild',
 'publicE2E':'2026-10-13T02-30-55-902Z-publicE2E'}
counts = {'unit': {'pass':877,'skip':1}, 'react':{'pass':65}, 'paper':{'pass':48},
 'historical':{'pass':11}, 'serviceWorker':{'pass':5},'authFixtures':{'pass':4},
 'lint':{'errors':0,'warnings':51},'publicBuild':{'exit':0},'publicE2E':{'pass':498,'skip':492,'fail':0,'flaky':0}}
rows = []
for label, name in names.items():
    path = GATES + name + '.json'; gate = read(path)
    assert gate['status'] == 0
    assert set(gate['inputs']) == set(current)
    differences = {p:{'executed':h,'delivered':current[p]} for p,h in gate['inputs'].items() if h != current[p]}
    assert set(differences) <= {'tests/authenticated/guard.test.mjs','tests/midasquota/build-guard.cjs'}
    assert gate['dependencies'] == reference['dependencies']
    assert gate['installedLockSha256'] == reference['installedLockSha256']
    rows.append({'label':label,'result':'REUSED_BY_INPUT_IDENTITY_NOT_REEXECUTED',
      'executedObservedHead':gate['observedHead'],'reconciledCandidate':SHA,
      'manifest':artifact(path),'log':artifact(GATES + name + '.log'),
      'command':gate['command'],'startedAt':gate['startedAt'],'finishedAt':gate['finishedAt'],
      'counts':counts[label], 'inputCount':len(current),'differences':differences,
      'boundary':'No dependency on the two changed test guard files found in selected suite. This is bounded direct-dependency review, not exhaustive graph certification.' if differences else 'All 1058 inputs identical to candidate blobs and worktree.'})
carry = read('audits/midas-t1-20261012/corrections-20261013/carried-sql.json')
sql_inputs = dict(carry['inputs'])
sql_inputs['migrations/v7.0-entraide.sql'] = 'ca16117919dca2703780b14b064383f992739a3f6d601cbf738d9887511d1f24'
old_manifest = read(GATES + '2026-10-12T23-38-47-536Z-typecheck.json')
for p,h in sql_inputs.items():
    assert digest(blob(OLD,p)) == h == digest(blob(SHA,p)) == digest((ROOT/p).read_bytes()),p
    if p != 'schema.sql': assert old_manifest['inputs'][p] == h,p
assert carry['dependencies'] == reference['dependencies']
assert carry['installedLockSha256'] == reference['installedLockSha256']
sql_gates = []
for label, count in [('backend',7),('postgres',29)]:
    p = 'audits/midas-t8-20261012/authenticated-c6d1764/' + label
    gate = read(p+'.json')
    assert gate['exitCode'] == 0 and gate['before']['sha'] == OLD
    assert gate['before']['inputsDigest'] == gate['after']['inputsDigest']
    assert gate['logSha256'] == digest((ROOT/(p+'.log')).read_bytes())
    sql_gates.append({'label':label,'passed':count,'result':'HISTORICAL_REUSED_NOT_REEXECUTED',
       'executedSha':OLD,'candidate':SHA,'record':artifact(p+'.json'),'log':artifact(p+'.log'), 'command':gate['command']})
save('reuse.json', {'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'candidate':SHA,
 'verifiedCurrentInputs':len(current),'dependencies':{k:v['sha256'] for k,v in reference['dependencies'].items()},
 'installedLockSha256':reference['installedLockSha256'],'gates':rows,'sql':{'inputs':sql_inputs,'count':len(sql_inputs),'gates':sql_gates,
 'carryOmissionCorrected':'backend.mjs reads migrations/v7.0-entraide.sql; added and verified against old manifest and both commits',
 'boundary':'Selected SQL/backend dependency boundary; new browser mutations use fresh real PostgreSQL separately'},
 'excludedHistoricalGates':{'quota':'changed build guard consumed; rerun required','niyama':'9 read files absent from execution manifest; fresh run required','typecheck':'fresh local compiler and exact tsconfig run planned'}})
# Preserve all 990 project/test identities, especially every ignored historical case.
result_path = GATES + '2026-10-13T02-30-55-902Z-public-results.json'
result = read(result_path); matrix = []
def walk(suite, parents):
    trail = parents + [suite['title']]
    for spec in suite.get('specs',[]):
        for test in spec['tests']:
            matrix.append({'file':spec['file'],'line':spec['line'],'title':spec['title'],'suite':trail,
              'project':test['projectName'],'status':test['status'],
              'results':[{'status':r['status'],'durationMs':r['duration'],'retry':r['retry']} for r in test['results']],
              'candidateSha':SHA,'evidenceMode':'REUSED_T1_ALL_INPUTS_MATCH','originalResultUnchanged':True})
    for child in suite.get('suites',[]): walk(child,trail)
for suite in result['suites']: walk(suite,[])
assert len(matrix) == 990
assert collections.Counter(row['status'] for row in matrix) == {'expected':498,'skipped':492}
historical = json.loads((QA/'authenticated-c6d1764/historical-skips.json').read_text())
skipped = {(r['file'],r['line'],r['title'],r['project']) for r in matrix if r['status']=='skipped'}
for row in historical['cases']:
    assert (row['file'],row['line'],row['title'],row['project']) in skipped, row
save('public-990.json',{'source':artifact(result_path),'stats':result['stats'],'cases':matrix})
overlay_path='audits/midas-t1-20261012/corrections-20261013/crosswalk-344-overlay.json'
overlay=read(overlay_path)
owner=json.loads((OUT/'owner-report.json').read_text())
assert owner['sha']==SHA and not owner['dirty']
for project in owner['projects']: assert len(project['critical']['checks'])==16
for row in overlay['cases']:
    row['candidateSha']=SHA
    row['originalResultUnchanged']='SKIPPED'
    row['independentEvidence']='owner-report.json'
    row['independentAssessment'] = row['newCoverage']
    row['independentBoundary']='Per-assertion bounded evidence only; WebKit project overall FAIL due to uncaught RSC; no blanket project PASS.'
    if row['newCoverage'] != 'NO_NEW_COMPLETE_EQUIVALENCE':
        row['remaining']=row['remaining'].replace('Independent T8 ACK pending;', 'Assertions executed by T8 on 626; overall acceptance refused for separate defects;')
save('historical-492.json',{'candidateSha':SHA,'historicalResult':'492 SKIPPED remain SKIPPED',
 'source':artifact(overlay_path),'applicabilityBuckets':historical['summary'],
 'currentPublicEvidence':'public-990.json','criticalPaperBacktestSWOutside344':True,
 'overlayCountsNotPassCounts':overlay['newCoverageCounts'],'groups':overlay['groups'],
 'cases344':overlay['cases'],'historicalCases492':historical['cases']})
print(json.dumps({'gates':len(rows),'sqlInputs':len(sql_inputs),'publicInstances':len(matrix),'historicalSkipped':len(skipped),'candidate':SHA}))
