// Evidence overlay: original QA results are immutable, never SKIP -> PASS.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const reportPath = process.argv[2];
assert.match(reportPath ?? '', /^audits\/midas-t1-20261012\/corrections-20261013\/midas-auth-local-[A-Za-z0-9]+\/report\.json$/);
const reportBytes = readFileSync(reportPath);
const report = JSON.parse(reportBytes);
assert.equal(report.passed, true);
assert.equal(report.projects.length, 2);
for (const project of report.projects) {
  assert.equal(project.passed, true); assert.deepEqual(project.pageErrors, []);
  assert.equal(project.critical.checks.length, 16);
}
const historicalPath = 'audits/midas-t8-20261012/reconciliation-c6d1764/crosswalk-344.json';
const historical = JSON.parse(readFileSync(historicalPath));
const groups = {};
const cases = historical.cases.map(item => {
  const project = report.projects.find(row => row.name === item.historical.project);
  assert.ok(project);
  const result = { id: item.id, logicalCaseId: item.logicalCaseId, project: item.historical.project,
    title: item.historical.title, group: item.postShaTestGroup, historicalResult: 'SKIPPED',
    historicalAssessment: item.assessment, historicalEvidence: item.evidence,
    historicalResidual: item.exactResidual, newCoverage: 'NO_NEW_COMPLETE_EQUIVALENCE',
    newEvidence: [], remaining: item.exactResidual || 'Bounded historical equivalence only; unchanged input identity required.' };
  const covered = text => {
    result.newCoverage = 'EXECUTED_LOCAL_EQUIVALENT_BOUNDED';
    result.newEvidence = [{ report: reportPath, assertion: text, project: project.name }];
    result.remaining = 'Independent T8 ACK pending; original historical body remains SKIPPED. No provider/production proof.';
  };
  if (item.postShaTestGroup === 'T8-NEXT-AUTH_BAD_CREDENTIALS') {
    assert.ok(project.critical.checks.includes('real_wrong_password_refused'));
    covered('Real GoTrue400 + French invalid-credentials UI + anonymous paper401, followed by real valid login.');
  } else if (item.postShaTestGroup === 'T8-NEXT-AUTH_EXTRA_ROUTES') {
    if (item.historical.title.startsWith('Admin pages')) {
      result.newCoverage = 'EXECUTED_LOCAL_PARTIAL';
      result.newEvidence = [{ report: reportPath, assertion: '/admin/users and /admin/contests307 with exact login/next', project: project.name }];
      result.remaining = '/admin/withdrawals was not exercised in this extension; do not infer it from /admin/users.';
    } else {
      covered('Exact anonymous HTTP method/endpoint401, or exact protected307/login?next=pathname; no authorized cron execution. See critical.anonymous/redirects.');
    }
  } else if (item.postShaTestGroup === 'T8-NEXT-AUTH_SHELL') {
    assert.equal(project.shellNavigation.length, 4);
    covered('At1440x1000 authenticated visible sidebar actual clicks: alerts/backtesting/settings/paper, exact final URLs. Mobile/clavier/zoom remain T7.');
  } else if (item.historical.title === 'Registration form has CGU, CGV and Privacy links') {
    covered('Visible links selected by exact href and clicked; each final legal URL asserted, all pageerrors retained.');
  } else if (item.postShaTestGroup === 'T8-NEXT-AUTH_LOGOUT') {
    result.newCoverage = 'EXECUTED_LOCAL_PARTIAL';
    result.newEvidence = [{ report: reportPath, assertion: 'Both UI logout entries, API401, refresh400 after normal logout; cookies cleared during outage and real login recovery.', project: project.name }];
    result.remaining = 'No server revocation claim during outage. No exhaustive browser back/reload or deployed-bundle equivalence. Historical implementation-specific assertions remain subject to accepted contract.';
  }
  (groups[item.postShaTestGroup] ??= { instances: 0, statuses: {}, remaining: new Set() });
  const group = groups[item.postShaTestGroup]; group.instances++;
  group.statuses[result.newCoverage] = (group.statuses[result.newCoverage] ?? 0) + 1;
  group.remaining.add(result.remaining);
  return result;
});
assert.equal(cases.length, 344); assert.equal(new Set(cases.map(row => row.id)).size, 344);
const output = { source: historicalPath, report: reportPath,
  reportSha256: createHash('sha256').update(reportBytes).digest('hex'),
  mode: 'T1_LOCAL_NEW_ASSERTIONS_NOT_INDEPENDENT_ACK_NOT_HISTORICAL_RESULT_REWRITE',
  historicalSkipped: 492, pertinentInstances: 344, distinctCases: 172,
  originalAssessmentCounts: historical.summary.assessmentCounts,
  newCoverageCounts: Object.fromEntries([...new Set(cases.map(row => row.newCoverage))].map(status => [status, cases.filter(row => row.newCoverage === status).length])),
  groups: Object.fromEntries(Object.entries(groups).map(([key, value]) => [key, { ...value, remaining: [...value.remaining] }])),
  criticalOutside344: report.projects.map(project => ({ project: project.name, assertions: project.critical.checks,
    nativeServiceWorker: project.nativeServiceWorker, layout: project.paperLayout, performance: project.performance })), cases };
writeFileSync('audits/midas-t1-20261012/corrections-20261013/crosswalk-344-overlay.json', JSON.stringify(output, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ instances: cases.length, groups: Object.keys(groups).length, statuses: output.newCoverageCounts, historicalSkippedUnchanged: 492 }));
