"""Independent T8 execution of immutable T1 c6d1764. No installation or .env reads.

Reuse T1's owned runtime and exclusive disposable backend; record every attempt.
The optional browser extension changes only test dispatch, never product code.
"""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import subprocess
import sys
import time

SUBJECT = 'c6d17641ab3a8680028c93d9e83613cfe9a3ca65'
ROOT = Path('/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012')
QA = Path(__file__).resolve().parent
OUT = QA / 'authenticated-c6d1764'
NODE = '/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node'
ENV = {'PATH': str(Path(NODE).parent) + ':/opt/homebrew/bin:/usr/bin:/bin',
       'NEXT_TELEMETRY_DISABLED': '1',
       'MIDAS_AUTH_DIRECTORY': '/private/tmp/midas-t1-auth-20261013.DRRYpD',
       'PLAYWRIGHT_BROWSERS_PATH': '/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers',
       'MIDAS_QA_SOURCE_SHA': SUBJECT,
       'PLAYWRIGHT_JSON_OUTPUT_FILE': str(OUT / 'public-e2e.json')}


def git(*args):
    return subprocess.check_output(['/usr/bin/git', *args], cwd=ROOT, env=ENV, stderr=subprocess.PIPE)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def snapshot():
    assert git('rev-parse', 'HEAD').decode().strip() == SUBJECT, 'Delivered HEAD changed'
    assert not git('status', '--porcelain'), 'T1 worktree no longer clean'
    manifest = json.loads((ROOT / 'audits/midas-t1-20261012/integrated-gates/2026-10-12T23-38-47-536Z-typecheck.json').read_text())
    inputs = dict(manifest['inputs'])
    # Only documented input delta in T1's postcommit identity: README, not code.
    inputs['tests/authenticated/README.md'] = 'f1df2790d15b869e85ffd7ebd6893ea9d3dde7d374fa6afb1e940d6915510bf6'
    inputs['schema.sql'] = digest(git('show', SUBJECT + ':schema.sql'))
    blobs = subprocess.check_output(['/usr/bin/git', 'cat-file', '--batch'], cwd=ROOT, env=ENV,
        input=''.join(SUBJECT + ':' + name + '\n' for name in inputs).encode(), stderr=subprocess.PIPE)
    cursor = 0
    for name, expected in inputs.items():
        assert not any(part.startswith('.env') for part in Path(name).parts)
        assert digest((ROOT / name).read_bytes()) == expected, name + ' worktree drift'
        end = blobs.index(b'\n', cursor)
        size = int(blobs[cursor:end].split()[2])
        assert digest(blobs[end + 1:end + 1 + size]) == expected, name + ' commit drift'
        cursor = end + size + 2
    for dep in manifest['dependencies'].values():
        for name, expected in dep['files']:
            assert digest((Path(dep['directory']) / name).read_bytes()) == expected, name + ' dependency drift'
    installed = digest((ROOT / 'node_modules/.package-lock.json').read_bytes())
    assert installed == manifest['installedLockSha256'], 'Installed lock changed'
    return {'sha': SUBJECT, 'worktree': str(ROOT), 'clean': True, 'verifiedInputs': len(inputs),
            'inputsDigest': digest(json.dumps(inputs, sort_keys=True).encode()),
            'dependencies': {k: v['sha256'] for k, v in manifest['dependencies'].items()},
            'installedLockSha256': installed,
            'freeBytes': os.statvfs(ROOT).f_bavail * os.statvfs(ROOT).f_frsize}


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    label = sys.argv[1]
    commands = {
        'regressions': [NODE, '--test', '--test-concurrency=1', 'audits/midas-t8-20261012/runtime-isolation.test.mjs', 'audits/midas-t8-20261012/reconciliation-regressions.test.mjs'],
        'backend': [NODE, '--test', '--test-reporter=tap', 'tests/authenticated/backend.integration.mjs'],
        'postgres': [NODE, 'tests/authenticated/run-postgres.mjs'],
        'authenticated': [NODE, '--import', str(QA / 'authenticated-extension-loader.mjs'), 'tests/authenticated/run-local.mjs'],
        'independent': [NODE, '--import', str(QA / 'authenticated-independent-loader.mjs'), 'tests/authenticated/run-local.mjs'],
        'independent-webkit': [NODE, '--import', str(QA / 'authenticated-independent-loader.mjs'), 'tests/authenticated/run-local.mjs'],
        'webkit-late-isolated': [NODE, '--import', str(QA / 'authenticated-independent-loader.mjs'), 'tests/authenticated/run-local.mjs'],
        'build': [NODE, 'tests/midasquota/local-runtime.mjs', 'build'],
        'typecheck': [NODE, 'node_modules/typescript/bin/tsc', '--project', 'tsconfig.json', '--noEmit', '--incremental', 'false'],
        'e2e': [NODE, 'node_modules/@playwright/test/cli.js', 'test', '--reporter=dot,json', '--output=' + str(OUT / 'playwright-artifacts')],
    }
    command = commands[label]
    if label == 'independent-webkit': ENV['MIDAS_QA_FOCUS'] = 'webkit-diagnostics'
    if label == 'webkit-late-isolated': ENV['MIDAS_QA_FOCUS'] = 'webkit-late-isolated'
    before = snapshot()
    qa_inputs = {p.name: digest(p.read_bytes()) for p in [Path(__file__), *QA.glob('authenticated-*.mjs')]}
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    clock = time.monotonic()
    usage_before = resource.getrusage(resource.RUSAGE_CHILDREN)
    # A unique attempt suffix preserves failed probes. No secret-bearing environment inherited.
    name = label + (('-' + sys.argv[2]) if len(sys.argv) > 2 else '')
    with (OUT / (name + '.log')).open('x') as log:
        child = subprocess.Popen(command, cwd=ROOT, env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        for line in child.stdout:
            line = re.sub(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[jwt-redacted]', line)
            log.write(line)
            log.flush()
        code = child.wait()
    elapsed = time.monotonic() - clock
    usage_after = resource.getrusage(resource.RUSAGE_CHILDREN)
    record = {'label': label, 'before': before, 'qaInputs': qa_inputs, 'startedAt': started,
              'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'command': command, 'environment': ENV, 'exitCode': code, 'elapsedSeconds': elapsed,
              'resources': {'userSeconds': usage_after.ru_utime - usage_before.ru_utime,
                            'systemSeconds': usage_after.ru_stime - usage_before.ru_stime,
                            'maxRssBytesDarwin': usage_after.ru_maxrss,
                            'scope': 'getrusage waited children; not simultaneous process-tree RSS'},
              'logSha256': digest((OUT / (name + '.log')).read_bytes()), 'after': snapshot()}
    (OUT / (name + '.json')).write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps({k: record[k] for k in ['label', 'exitCode', 'elapsedSeconds']}), flush=True)
    sys.exit(code)
