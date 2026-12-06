"""Prepared OVH verification only: no deployment, migrations or network probes.

Prepend CANDIDATE/BASELINE full commits to this source before execution.
BUILD_RECEIPT_PATH is optional; no identifier or image digest is invented here.
Do not execute until the existing build has completed and coordination permits
one bounded, disposable, network-isolated MIDAS smoke container.
"""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import uuid

ROOT = Path('/opt/purama/apps/midas')
SERVICES = ('app', 'watchdog', 'live-worker', 'analysis-worker')
MODULES = ('watchdog.mjs', 'watchdog-alerts.mjs', 'watchdog-probe.mjs',
           'watchdog-supervision.mjs', 'supervision-core.mjs',
           'supervision-evaluators.mjs', 'live-worker.mjs',
           'analysis-worker.mjs', 'analysis-cycle-evidence.mjs')


class GateError(RuntimeError):
    """Only fixed, non-secret reason codes may leave the verifier."""


def require(condition, reason):
    if not condition:
        raise GateError(reason)


def preamble_values(values, root=ROOT):
    candidate, baseline = values.get('CANDIDATE'), values.get('BASELINE')
    require(all(isinstance(x, str) and re.fullmatch(r'[0-9a-f]{40}', x)
                for x in (candidate, baseline)), 'PINNED_COMMITS_REQUIRED')
    require(candidate != baseline, 'CANDIDATE_EQUALS_BASELINE')
    receipt = Path(values.get('BUILD_RECEIPT_PATH',
                             root / 'runtime' / ('build-protection-' + candidate[:7] + '.json')))
    require(receipt.is_absolute() and receipt.parent == root / 'runtime', 'BUILD_RECEIPT_PATH_REFUSED')
    return candidate, baseline, receipt


def verify_receipt(receipt, candidate, baseline):
    require(receipt.get('status') == 'PASS_BUILD_ONLY', 'BUILD_NOT_PASS')
    require(receipt.get('candidate') == candidate and receipt.get('baseline') == baseline,
            'BUILD_IDENTITY_MISMATCH')
    require(all(isinstance(receipt.get(key), str) and re.fullmatch(r'sha256:[0-9a-f]{64}', receipt[key])
                for key in ('image', 'rollback_image')), 'BUILD_DIGESTS_MISSING')


def verify_image(image, expected):
    require(image.get('Id') == expected, 'IMAGE_DIGEST_MISMATCH')
    config = image.get('Config') or {}
    require(config.get('User') in ('nextjs', '1001', '1001:1001'), 'IMAGE_NOT_NONROOT')
    env = dict(x.split('=', 1) for x in config.get('Env', []) if '=' in x)
    require(env.get('LIVE_TRADING_ENABLED') == 'false', 'IMAGE_LIVE_NOT_FALSE')
    require(not config.get('Volumes'), 'IMAGE_IMPLICIT_VOLUMES_REFUSED')
    return {'id': expected, 'user': config['User'], 'live_false': True}


def smoke_program(source_hashes):
    return r"""
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
assert.equal(process.env.LIVE_TRADING_ENABLED, 'false');
assert.equal(process.getuid(), 1001);
assert.equal(process.getgid(), 1001);
const expected = """ + json.dumps(source_hashes, sort_keys=True) + r""";
const entries = ['/app/source/server.js', '/app/watchdog.mjs', '/app/live-worker.mjs', '/app/analysis-worker.mjs'];
for (const file of new Set([...entries, ...Object.keys(expected)])) {
  assert.ok(fs.statSync(file).isFile());
  const checked = spawnSync(process.execPath, ['--check', file], { stdio: 'pipe', timeout: 5000 });
  assert.equal(checked.status, 0, 'IMAGE_MODULE_SYNTAX_FAILED');
}
for (const [file, digest] of Object.entries(expected)) {
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), digest, 'IMAGE_MODULE_IDENTITY_FAILED');
}
assert.ok(fs.statSync('/app/source/.next/BUILD_ID').isFile());
let fetchCalls = 0;
globalThis.fetch = () => { fetchCalls++; throw new Error('NETWORK_FORBIDDEN'); };
// Only pure observation modules are imported. Entry points are syntax checked,
// never started: no worker, web server, provider or database request is made.
const { summarizeWatchdogChecks } = await import('/app/watchdog-supervision.mjs');
const { buildSupervisionSnapshot } = await import('/app/supervision-core.mjs');
const observedAt = '2026-10-20T00:00:00.000Z';
const paths = ['/api/status', '/api/cron/broker-readiness', '/api/cron/reconciliation', '/api/cron/live-reconciliation'];
const summary = summarizeWatchdogChecks(paths.map(path => ({ path, ok: true, latencyMs: 1 })), observedAt);
assert.equal(summary.schema, 'midas.supervision.v2');
assert.equal(summary.scope, 'endpoint_observations_only');
assert.equal(summary.state, 'healthy');
assert.equal(summary.fullQualification, false);
assert.equal(summary.financialActions, 'forbidden');
assert.equal(summary.automaticRestarts, 'forbidden');
const incomplete = buildSupervisionSnapshot({ observedAt });
assert.equal(incomplete.orders.status, 'unknown');
assert.equal(incomplete.reconciliation.status, 'unknown');
assert.equal(incomplete.readiness.ready, false);
assert.equal(fetchCalls, 0);
console.log(JSON.stringify({ status: 'PASS_IMAGE_OFFLINE', entrypoints: entries.length,
  syntaxCheckedFiles: new Set([...entries, ...Object.keys(expected)]).size,
  sourceHashesVerified: Object.keys(expected).length, pureSupervisionImport: 'PASS',
  workersStarted: 0, financialRequests: 0, fetchCalls, uid: process.getuid(),
  live: false, network: 'none', readOnly: true, fullQualification: false }));
"""


def run_command(args, **kwargs):
    result = subprocess.run(args, capture_output=True, text=True, timeout=kwargs.pop('timeout', 20), **kwargs)
    require(result.returncode == 0, 'COMMAND_FAILED_DETAILS_WITHHELD')
    return result.stdout


def container_snapshot():
    return sorted(run_command(['docker', 'ps', '-a', '--no-trunc', '--format',
                              '{{.ID}} {{.Names}} {{.Image}} {{.State}}']).splitlines())


def verify(values):
    candidate, baseline, receipt_path = preamble_values(values)
    require(receipt_path.is_file() and not receipt_path.is_symlink(), 'BUILD_RECEIPT_MISSING')
    receipt = json.loads(receipt_path.read_text())
    verify_receipt(receipt, candidate, baseline)
    before = container_snapshot()
    volumes_before = sorted(run_command(['docker', 'volume', 'ls', '-q']).splitlines())
    vault = ROOT / 'runtime/.env'
    vault_before = hashlib.sha256(vault.read_bytes()).digest()
    images, compose = {}, []
    for tag, digest in ((candidate, receipt['image']), (baseline, receipt['rollback_image'])):
        release = ROOT / 'releases' / tag
        image = json.loads(run_command(['docker', 'image', 'inspect', 'purama-midas:' + tag]))[0]
        images[tag] = verify_image(image, digest)
        env = dict(os.environ, MIDAS_DEPLOY_ROOT=str(release), MIDAS_IMAGE_TAG=tag, LIVE_TRADING_ENABLED='false')
        command = ['docker', 'compose', '--project-name', 'purama-midas', '--env-file', str(vault),
                   '-f', str(release / 'source/deploy/ovh/compose.yaml')]
        run_command(command + ['config', '--quiet'], env=env)
        available = run_command(command + ['config', '--services'], env=env).split()
        require(all(service in available for service in SERVICES), 'FOUR_SERVICE_SCOPE_MISSING')
        run_command(['bash', '-n', str(release / 'source/deploy/ovh/rollback-production.sh')])
        compose.append({'tag': tag, 'config_valid': True, 'four_target_services_present': True,
                        'rollback_script_syntax': 'PASS', 'business_rollback_qualified': False})
    source_hashes = {}
    for module in MODULES:
        path = ROOT / 'releases' / candidate / 'source/deploy/ovh' / module
        require(path.is_file() and not path.is_symlink(), 'SMOKE_SOURCE_MODULE_MISSING')
        source_hashes['/app/' + module] = hashlib.sha256(path.read_bytes()).hexdigest()
    smoke_name = 'midas-t1-offline-' + candidate[:7] + '-' + uuid.uuid4().hex[:10]
    smoke_label = 'midas.t1.offline-check=' + smoke_name
    args = ['docker', 'run', '--rm', '--pull', 'never', '--name', smoke_name, '--label', smoke_label,
            '--network', 'none', '--read-only', '--user', '1001:1001', '--cap-drop', 'ALL',
            '--security-opt', 'no-new-privileges', '--memory', '256m', '--cpus', '0.5',
            '--pids-limit', '64', '--no-healthcheck', '--tmpfs', '/tmp:rw,nosuid,noexec,size=64m',
            '--entrypoint', 'node', receipt['image'], '--input-type=module', '-e', smoke_program(source_hashes)]
    try:
        smoke = json.loads(run_command(args, timeout=60))
        require(smoke.get('status') == 'PASS_IMAGE_OFFLINE', 'OFFLINE_SMOKE_NOT_PASS')
    finally:
        # A timed-out Docker client can leave its container running. Inspect and
        # remove only this unique, labeled smoke container, never another service.
        existing = subprocess.run(['docker', 'container', 'inspect', smoke_name],
                                  capture_output=True, text=True, timeout=10)
        if existing.returncode == 0:
            own = json.loads(existing.stdout)[0]
            require(own.get('Image') == receipt['image'] and
                    (own.get('Config', {}).get('Labels') or {}).get('midas.t1.offline-check') == smoke_name,
                    'SMOKE_CLEANUP_IDENTITY_MISMATCH')
            run_command(['docker', 'container', 'rm', '-f', own['Id']])
    require(before == container_snapshot(), 'EXISTING_CONTAINERS_CHANGED')
    require(volumes_before == sorted(run_command(['docker', 'volume', 'ls', '-q']).splitlines()), 'VOLUMES_CHANGED')
    require(vault_before == hashlib.sha256(vault.read_bytes()).digest(), 'VAULT_CHANGED')
    return {'checked_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'status': 'PASS_OFFLINE_IMAGE_ONLY', 'candidate': candidate, 'baseline': baseline,
            'images': images, 'compose': compose, 'offline_smoke': smoke,
            'containers_volumes_vault_unchanged': True,
            'business_rollback': {'status': 'BLOCKED', 'reason': 'LEDGER_AWARE_FALLBACK_NOT_QUALIFIED',
                                  'baseline_retained_only': True},
            'deployment_ready': False, 'deployed': False, 'rollback_executed': False,
            'migration_executed': False, 'financial_requests': 0,
            'https_oauth_not_tested_offline': True}


if __name__ == '__main__':
    try:
        print(json.dumps(verify(globals()), indent=2))
    except Exception as error:
        reason = str(error) if isinstance(error, GateError) else None
        print(json.dumps({'status': 'BLOCKED_OFFLINE_VERIFICATION',
                          'reason': reason, 'error_class': type(error).__name__,
                          'details_withheld': True, 'deployed': False, 'financial_requests': 0}))
        raise SystemExit(1) from None
