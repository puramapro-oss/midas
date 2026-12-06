#!/usr/bin/env python3
"""Stop only our native worker and start a separately recorded overlay worker."""
from pathlib import Path
import datetime
import json
import os
import signal
import subprocess
import time

R = Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
assert 'overlay' in Path('/proc/filesystems').read_text()
old = json.loads((R / 'image-preparation.json').read_text())
pid = old['pid']
if Path(f'/proc/{pid}/exe').exists():
    assert Path(f'/proc/{pid}/exe').resolve() == R / 'buildkit-tools/bin/buildkitd'
    assert str(R / 'buildkit.toml').encode() in Path(f'/proc/{pid}/cmdline').read_bytes()
    os.kill(pid, signal.SIGTERM)
for _ in range(300):
    if not Path(f'/proc/{pid}').exists():
        break
    if Path(f'/proc/{pid}/stat').read_text().split(')')[1].split()[0] == 'Z':
        break
    time.sleep(.1)
else:
    raise RuntimeError('OWN_NATIVE_BUILDKIT_DID_NOT_STOP')
config = R / 'buildkit-overlay.toml'
with config.open('x') as stream:
    stream.write((R / 'buildkit.toml').read_text().replace('snapshotter = "native"', 'snapshotter = "overlayfs"').replace('buildkit-state', 'buildkit-overlay-state').replace('buildkit.sock', 'buildkit-overlay.sock'))
group = Path(old['cgroup'])
def own_group():
    (group / 'cgroup.procs').write_text(str(os.getpid()))
with (R / 'buildkit-overlay-daemon.log').open('xb') as log:
    process = subprocess.Popen([str(R / 'buildkit-tools/bin/buildkitd'), '--config', str(config), '--oci-worker-net', 'host'], stdout=log, stderr=log, start_new_session=True, preexec_fn=own_group, env={'PATH': str(R / 'buildkit-tools/bin') + ':/usr/sbin:/usr/bin:/bin', 'TMPDIR': str(R / 'buildkit-tmp'), 'HOME': str(R)})
for _ in range(100):
    assert process.poll() is None, 'OWN_OVERLAY_BUILDKIT_FAILED'
    if (R / 'buildkit-overlay.sock').exists():
        break
    time.sleep(.1)
assert (R / 'buildkit-overlay.sock').exists()
receipt = {'status': 'PASS', 'checked_at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'old_pid_stopped': pid, 'pid': process.pid, 'snapshotter': 'overlayfs', 'socket': str(R / 'buildkit-overlay.sock'), 'root': str(R / 'buildkit-overlay-state'), 'cgroup': str(group), 'shared_docker_mutations': 0, 'old_artifacts_preserved': True}
(R / 'image-overlay-preparation.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
