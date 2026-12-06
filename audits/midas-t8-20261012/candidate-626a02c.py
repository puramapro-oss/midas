"""T8 independent immutable-candidate execution; no installs or inherited secrets."""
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

SUBJECT = '626a02c065a9d675130a9075d64363fb38e76d90'
ROOT = Path('/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012')
QA = Path(__file__).resolve().parent
OUT = QA / 'authenticated-626a02c'
NODE = '/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node'
ENV = {'PATH': str(Path(NODE).parent) + ':/opt/homebrew/bin:/usr/bin:/bin',
       'NEXT_TELEMETRY_DISABLED': '1',
       'MIDAS_AUTH_DIRECTORY': '/private/tmp/midas-t1-auth-20261013.DRRYpD',
       'MIDAS_VALKEY_DIRECTORY': '/private/tmp/midas-t1-valkey-20261013.0pGK2c/valkey-8.1.10/src',
       'PLAYWRIGHT_BROWSERS_PATH': '/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers',
       'MIDAS_QA_SOURCE_SHA': SUBJECT}


def git(*args):
    return subprocess.check_output(['/usr/bin/git', *args], cwd=ROOT, env=ENV, stderr=subprocess.PIPE)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def snapshot():
    assert git('rev-parse', 'HEAD').decode().strip() == SUBJECT, 'Delivered HEAD changed'
    assert not git('status', '--porcelain'), 'T1 worktree no longer clean'
    manifest_path = ROOT / 'audits/midas-t1-20261012/integrated-gates/2026-10-13T02-30-55-902Z-publicE2E.json'
    manifest = json.loads(manifest_path.read_text())
    inputs = dict(manifest['inputs'])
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
    extra_inputs = {}
    niyama_source = (ROOT / 'scripts/check-niyama-decisions.mjs').read_text()
    for relative in re.findall(r"new URL\('([^']+)'", niyama_source):
        name = str((ROOT / 'scripts' / relative).resolve().relative_to(ROOT))
        expected = digest(git('show', SUBJECT + ':' + name))
        assert digest((ROOT / name).read_bytes()) == expected, name + ' NIYAMA drift'
        extra_inputs[name] = expected
    installed = digest((ROOT / 'node_modules/.package-lock.json').read_bytes())
    assert installed == manifest['installedLockSha256'], 'Installed lock changed'
    return {'sha': SUBJECT, 'worktree': str(ROOT), 'clean': True, 'verifiedInputs': len(inputs), 'niyamaReadInputs': extra_inputs,
            'manifest': str(manifest_path.relative_to(ROOT)), 'manifestSha256': digest(manifest_path.read_bytes()),
            'inputsDigest': digest(json.dumps(inputs, sort_keys=True).encode()),
            'dependencies': {k: v['sha256'] for k, v in manifest['dependencies'].items()},
            'installedLockSha256': installed,
            'freeBytes': os.statvfs(ROOT).f_bavail * os.statvfs(ROOT).f_frsize}


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    label = sys.argv[1]
    commands = {
        'authenticated': [NODE, 'tests/authenticated/run-local.mjs'],
        'independent': [NODE, '--import', str(QA / 'candidate-626a02c-loader.mjs'), 'tests/authenticated/run-local.mjs'],
        'mutations': [NODE, '--import', str(QA / 'candidate-626a02c-loader.mjs'), 'tests/authenticated/run-local.mjs'],
        'webkitExpiry': [NODE, '--import', str(QA / 'candidate-626a02c-loader.mjs'), 'tests/authenticated/run-local.mjs'],
        'niyama': [NODE, 'scripts/check-niyama-decisions.mjs'],
        'quota': [NODE, '--experimental-strip-types', '--experimental-test-module-mocks', '--import', './test/register-test-loader.mjs', '--test', '--test-concurrency=1', '--test-reporter=tap', 'tests/midasquota/execution.test.mjs', 'tests/midasquota/legacy-quota.test.mjs', 'tests/midasquota/local-runtime.test.mjs'],
        'postgres': [NODE, 'tests/authenticated/run-postgres.mjs'],
        'typecheck': [NODE, 'node_modules/typescript/bin/tsc', '--project', 'tsconfig.json', '--noEmit', '--incremental', 'false'],
    }
    before = snapshot()
    if label == 'preflight':
        (OUT / 'preflight.json').write_text(json.dumps(before, indent=2) + '\n')
        print(json.dumps(before)); sys.exit(0)
    command = commands[label]
    if label in ('mutations', 'webkitExpiry'): ENV['MIDAS_T8_FOCUS'] = 'mutations'
    if label == 'webkitExpiry': ENV['MIDAS_T8_PROJECT'] = 'iPhone 14'
    name = label + (('-' + sys.argv[2]) if len(sys.argv) > 2 else '')
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    clock = time.monotonic()
    usage_before = resource.getrusage(resource.RUSAGE_CHILDREN)
    with (OUT / (name + '.log')).open('x') as log:
        child = subprocess.Popen(command, cwd=ROOT, env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        for line in child.stdout:
            line = re.sub(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[jwt-redacted]', line)
            log.write(line); log.flush()
            print(line, end='', flush=True)
        code = child.wait()
    usage_after = resource.getrusage(resource.RUSAGE_CHILDREN)
    record = {'label': label, 'before': before, 'startedAt': started,
              'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'command': command, 'environment': ENV, 'exitCode': code, 'elapsedSeconds': time.monotonic() - clock,
              'resources': {'userSeconds': usage_after.ru_utime - usage_before.ru_utime,
                            'systemSeconds': usage_after.ru_stime - usage_before.ru_stime,
                            'maxRssBytesDarwin': usage_after.ru_maxrss,
                            'scope': 'waited children; not simultaneous process-tree RSS'},
              'qaInputs': {p.name: digest(p.read_bytes()) for p in QA.glob('candidate-626a02c*') if p.is_file()},
              'logSha256': digest((OUT / (name + '.log')).read_bytes()), 'after': snapshot()}
    (OUT / (name + '.json')).write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps({k: record[k] for k in ['label', 'exitCode', 'elapsedSeconds']}), flush=True)
    sys.exit(code)
