"""Sequential local-only guard. Per-file hard cap plus aggregate/time watchdog."""
import argparse
import json
import os
from pathlib import Path
import resource
import signal
import subprocess
import sys
import time

p = argparse.ArgumentParser()
p.add_argument('--root', type=Path, required=True)
p.add_argument('--seconds', type=float, default=120)
p.add_argument('--budget', type=int, default=128 * 1024**2)
p.add_argument('--file-limit', type=int, default=32 * 1024**2)
p.add_argument('command', nargs=argparse.REMAINDER)
a = p.parse_args()
assert a.command and a.root.is_dir()
def usage():
    return sum(f.stat().st_size for f in a.root.rglob('*') if f.is_file())
def limits():
    resource.setrlimit(resource.RLIMIT_FSIZE, (a.file_limit, a.file_limit))
start = time.monotonic()
child = subprocess.Popen(a.command, start_new_session=True, preexec_fn=limits)
reason = None
peak = usage()
try:
    while child.poll() is None:
        size = usage()
        peak = max(peak, size)
        if size >= a.budget - a.file_limit:
            reason = 'aggregate-reserve'
        elif time.monotonic() - start >= a.seconds:
            reason = 'timeout'
        if reason:
            os.killpg(child.pid, signal.SIGKILL)
            break
        time.sleep(0.01)
    code = child.wait()
finally:
    if child.poll() is None:
        os.killpg(child.pid, signal.SIGKILL)
        child.wait()
print(json.dumps({'exit': code, 'stop': reason, 'peak_bytes': max(peak, usage()),
                  'seconds': round(time.monotonic() - start, 3), 'budget': a.budget,
                  'hard_per_file_limit': a.file_limit}))
sys.exit(0 if code == 0 and reason is None else 1)
